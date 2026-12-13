import { useCallback, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/providers/AuthProvider';
import { useApi } from '@/api/client';
import { useRoleAccess } from '@/providers/RoleAccessProvider';
import { useDataCache } from '@/providers/DataCacheProvider';
import { useSSE } from '@/hooks/useSSE';
import { Button } from '@/components/ui/Button';
import Modal, { ModalFooter } from '@/components/ui/Modal';
import { parseTransferProgress, type TransferProgress } from './transferProgress';
const labels: Record<TransferProgress['phase'], string> = {
  preparing: 'Preparing server files',
  streaming: 'Streaming server files',
  verifying: 'Verifying files on the destination',
  cancelling: 'Cancelling transfer',
  failed: 'Transfer interrupted — checking server status',
};
export function TransferRecovery({
  tenantId,
  serverId,
  onRefresh,
}: {
  tenantId: string;
  serverId: string;
  onRefresh: () => void;
}) {
  const { token } = useAuth();
  const getToken = useCallback(() => token, [token]);
  const api = useApi(getToken);
  const { can, access } = useRoleAccess();
  const { refreshServers } = useDataCache();
  const navigate = useNavigate();
  const [progress, setProgress] = useState<TransferProgress>();
  const [confirm, setConfirm] = useState<'cancel' | 'delete' | null>(null);
  const [pending, setPending] = useState(false);
  const [cancelRequested, setCancelRequested] = useState(false);
  const [error, setError] = useState('');
  const canConsole = can('servers:console', {
    serverId,
  });
  const canCancel =
    access?.role === 'owner' &&
    can('servers:settings', {
      serverId,
    });
  const canDelete = can('servers:delete', {
    serverId,
  });
  useSSE({
    tenantIds: canConsole ? [tenantId] : [],
    serverIds: canConsole ? [serverId] : [],
    onUpdate: (update) => {
      if (update.tenantId !== tenantId || update.type !== 'console_output' || update.data.serverId !== serverId) return;
      const line = update.data.line;
      if (!line.startsWith('[transfer')) return;
      setProgress((previous) => parseTransferProgress(line, previous) ?? previous);
      if (/completed|failure|cancelled/i.test(line)) onRefresh();
    },
  });
  const runAction = async () => {
    if (!confirm || pending) return;
    setPending(true);
    setError('');
    try {
      if (confirm === 'cancel') {
        await api.servers.cancelTransfer(tenantId, serverId);
        setCancelRequested(true);
        onRefresh();
      } else {
        await api.servers.delete(tenantId, serverId);
        await refreshServers(tenantId);
        void navigate('/servers');
      }
      setConfirm(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The action could not be completed. Please try again.');
    } finally {
      setPending(false);
    }
  };
  const phase = cancelRequested ? 'cancelling' : progress?.phase;
  return (
    <div className="w-full max-w-md space-y-5 text-left">
      <div className="rounded-lg border border-neutral-200 bg-white/60 p-4 dark:border-white/10 dark:bg-white/[.03]">
        <div className="flex items-center justify-between gap-3 text-sm">
          <span className="text-neutral-600 dark:text-neutral-300">
            {phase ? labels[phase] : 'Waiting for transfer progress'}
          </span>
          {progress?.percent != null && (
            <span className="font-mono tabular-nums text-orange-600 dark:text-orange-400">
              {Math.floor(progress.percent)}%
            </span>
          )}
        </div>
        <div
          className="mt-3 h-1.5 overflow-hidden rounded-full bg-neutral-200 dark:bg-white/10"
          role="progressbar"
          aria-label="Server file streaming progress"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progress?.percent ?? undefined}
        >
          <div
            className={`h-full rounded-full bg-brand transition-[width] duration-500 ${progress?.percent == null ? 'w-1/4 motion-safe:animate-pulse' : ''}`}
            style={
              progress?.percent != null
                ? {
                    width: `${progress.percent}%`,
                  }
                : undefined
            }
          />
        </div>
        <p className="mt-2 text-xs text-neutral-500 dark:text-neutral-400">
          {progress?.transferred
            ? `${progress.transferred} / ${progress.total} streamed. Destination verification follows.`
            : 'Progress updates arrive from the source node while files are streaming.'}
        </p>
      </div>
      {(canCancel || canDelete) && (
        <div className="flex flex-wrap justify-center gap-2">
          {canCancel && (
            <Button
              variant="secondary"
              disabled={cancelRequested}
              onClick={() => {
                setError('');
                setConfirm('cancel');
              }}
            >
              {cancelRequested ? 'Cancellation requested' : 'Cancel transfer'}
            </Button>
          )}
          {canDelete && (
            <Button
              variant="ghost"
              className="text-red-600 dark:text-red-400"
              onClick={() => {
                setError('');
                setConfirm('delete');
              }}
            >
              Delete server
            </Button>
          )}
        </div>
      )}
      <Modal
        open={confirm !== null}
        onClose={() => {
          if (!pending) setConfirm(null);
        }}
        closable={!pending}
        title={confirm === 'delete' ? 'Delete server?' : 'Cancel transfer?'}
        footer={
          <ModalFooter>
            <Button variant="ghost" disabled={pending} onClick={() => setConfirm(null)}>
              Go back
            </Button>
            <Button
              variant={confirm === 'delete' ? 'destructive' : 'primary'}
              isLoading={pending}
              onClick={() => {
                void runAction();
              }}
            >
              {confirm === 'delete' ? 'Delete permanently' : 'Cancel transfer'}
            </Button>
          </ModalFooter>
        }
      >
        <div className="space-y-5 p-5">
          <p className="text-sm text-neutral-600 dark:text-neutral-300">
            {confirm === 'delete'
              ? 'This permanently deletes this server and its files. This cannot be undone.'
              : 'Stop moving this server. Its original files stay on the source node. Controls become available after the node confirms cancellation.'}
          </p>
          {error && (
            <p role="alert" className="text-sm text-red-600 dark:text-red-400">
              {error}
            </p>
          )}
        </div>
      </Modal>
    </div>
  );
}
