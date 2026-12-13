import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { CheckIcon } from '@heroicons/react/24/outline';
import { useTenants } from '@/providers/TenantProvider';
import { useDataCache } from '@/providers/DataCacheProvider';
import { useSSE } from '@/hooks/useSSE';
import Spinner from '@/components/ui/Spinner';
import { cn } from '@/utils/cn';

const MIN_INSTALL_MS = 5000;
const SUCCESS_HOLD_MS = 1800;
const EXIT_MS = 180;

export function InstallingPage() {
  const { serverId = '' } = useParams();
  const { selectedTenantId } = useTenants();
  const { cache } = useDataCache();
  const navigate = useNavigate();

  const [phase, setPhase] = useState<'installing' | 'success'>('installing');
  const [leaving, setLeaving] = useState(false);
  const [seconds, setSeconds] = useState(0);

  const startedAtRef = useRef(Date.now());
  const installDoneRef = useRef(false);
  const successAtRef = useRef<number | null>(null);

  // If the server cannot be found at all, bail to the servers list.
  useEffect(() => {
    if (!selectedTenantId || !serverId) return;
    const known = cache.servers[selectedTenantId] || [];
    if (known.length && !known.some((s) => s.id === serverId)) {
      void navigate('/servers', { replace: true });
    }
  }, [serverId, selectedTenantId, cache, navigate]);

  useSSE({
    tenantIds: selectedTenantId && serverId ? [selectedTenantId] : [],
    serverIds: serverId ? [serverId] : [],
    onUpdate: (update) => {
      if (update.type === 'server_status') {
        const status = (update.data as { serverId?: string; status?: string } | undefined)?.status;
        if (typeof status === 'string' && status !== 'installing' && !installDoneRef.current) {
          installDoneRef.current = true;
        }
      }
    },
  });

  // State machine: hold at least MIN_INSTALL_MS, then play exit animation,
  // show the success line, then redirect to the console.
  useEffect(() => {
    const iv = setInterval(() => {
      const waited = Date.now() - startedAtRef.current;
      if (!installDoneRef.current) return;

      if (phase === 'installing' && waited >= MIN_INSTALL_MS) {
        setLeaving(true);
        setTimeout(() => {
          setSeconds(waited / 1000);
          setPhase('success');
          setLeaving(false);
          successAtRef.current = Date.now();
        }, EXIT_MS);
      } else if (phase === 'success' && successAtRef.current && Date.now() - successAtRef.current >= SUCCESS_HOLD_MS) {
        void navigate(`/server/${serverId}/console`, { replace: true });
      }
    }, 200);
    return () => clearInterval(iv);
  }, [phase, serverId, navigate]);

  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center px-4 text-center">
      {phase === 'installing' ? (
        <div className={cn('flex flex-col items-center gap-5', leaving && 'animate-modal-out')}>
          <Spinner size="lg" />
          <div className="space-y-1">
            <p className="text-sm font-medium text-neutral-900 dark:text-neutral-100">Your server is installing</p>
            <p className="text-sm text-neutral-500 dark:text-neutral-400">
              This may take up to 5 minutes. You&rsquo;ll be taken to the console when it&rsquo;s ready.
            </p>
          </div>
        </div>
      ) : (
        <div className="animate-modal-in flex flex-col items-center gap-4">
          <div className="relative isolate grid size-14 place-items-center overflow-hidden rounded-lg bg-orange-100 text-orange-600 dark:bg-orange-500/10 dark:text-orange-400">
            <span aria-hidden="true" className="shimmer-sweep -z-10" />
            <CheckIcon className="size-7" />
          </div>
          <p className="text-base font-medium text-neutral-900 dark:text-neutral-100">
            And {seconds.toFixed(2)}s later, another server is born...
          </p>
        </div>
      )}
    </div>
  );
}

export default InstallingPage;
