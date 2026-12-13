import { useLocation } from 'react-router-dom';
import { PageSkeleton, routeLoadingLayout } from '@/components/ui/Skeleton';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowPathIcon } from '@heroicons/react/24/outline';
import { useAuth } from '@/providers/AuthProvider';
import { useApi } from '@/api/client';
import { useDataCache } from '@/providers/DataCacheProvider';
import { EmptyState } from '@/components/ui/EmptyState';
import { Button } from '@/components/ui/Button';
import { TransferRecovery } from './TransferRecovery';

type Lifecycle = { status: string | null; transferring: boolean; installing: boolean };

/** Keep node-dependent pages unmounted while Pterodactyl locks server actions. */
export function ServerAvailability({
  tenantId,
  serverId,
  children,
}: {
  tenantId: string;
  serverId: string;
  children: ReactNode;
}) {
  const { pathname } = useLocation();
  const { token } = useAuth();
  const getToken = useCallback(() => token, [token]);
  const api = useApi(getToken);
  const { refreshServerDetails } = useDataCache();
  const [lifecycle, setLifecycle] = useState<Lifecycle | null>(null);
  const [error, setError] = useState(false);
  const checkRef = useRef<() => void>(() => {});

  useEffect(() => {
    let cancelled = false;
    let inFlight = false;
    let wasBusy = false;
    let timer: ReturnType<typeof setTimeout>;
    const check = async () => {
      if (inFlight || cancelled) return;
      inFlight = true;
      clearTimeout(timer);
      let delay = 5000;
      try {
        const next = await api.servers.lifecycle(tenantId, serverId);
        const busy = next.transferring || next.installing;
        if (wasBusy && !busy) {
          // The node and address may have changed during a transfer.
          await refreshServerDetails(tenantId, serverId);
        }
        if (cancelled) return;
        wasBusy = busy;
        setLifecycle(next);
        setError(false);
        delay = busy ? 5000 : 30000;
      } catch {
        if (!cancelled) setError(true);
      } finally {
        inFlight = false;
        if (!cancelled)
          timer = setTimeout(() => {
            if (document.visibilityState === 'visible') void check();
            else
              timer = setTimeout(() => {
                void check();
              }, 30000);
          }, delay);
      }
    };
    checkRef.current = () => {
      void check();
    };
    const onFocus = () => {
      void check();
    };
    const onChange = (event: Event) => {
      const path = (event as CustomEvent<{ path: string }>).detail?.path;
      if (path?.startsWith(`api/tenants/${tenantId}/servers/${serverId}/`)) void check();
    };
    void check();
    window.addEventListener('focus', onFocus);
    window.addEventListener('server-lifecycle-change', onChange);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('server-lifecycle-change', onChange);
    };
  }, [api, tenantId, serverId, refreshServerDetails]);

  const busy = lifecycle?.transferring || lifecycle?.installing;
  if (lifecycle && !busy) return children;
  if (!lifecycle && !error) return <PageSkeleton layout={routeLoadingLayout(pathname)} />;
  const transferring = lifecycle?.transferring;
  return (
    <div className="py-6" role="status" aria-live="polite">
      <EmptyState
        title={
          busy
            ? transferring
              ? 'Your server is transferring'
              : 'Your server is installing'
            : 'Unable to check server availability'
        }
        description={
          busy
            ? `${transferring ? 'Your server is moving to another node.' : 'Your server’s installation is in progress.'} Console, power controls, files and other server actions are temporarily unavailable. This page will reconnect automatically when it’s ready.`
            : 'We couldn’t check the server’s status. We’ll keep trying automatically.'
        }
        icon={<ArrowPathIcon className={busy ? 'motion-safe:animate-spin' : ''} />}
      >
        {transferring && (
          <TransferRecovery tenantId={tenantId} serverId={serverId} onRefresh={() => checkRef.current()} />
        )}
        {error && (
          <Button variant="secondary" onClick={() => checkRef.current()}>
            Check again
          </Button>
        )}
      </EmptyState>
    </div>
  );
}
