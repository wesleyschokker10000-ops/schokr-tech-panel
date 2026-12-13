import { Link, useParams } from 'react-router-dom';
import { TableShell } from '@/components/ui/TableShell';
import Modal, { ModalFooter } from '@/components/ui/Modal';
import { StatusBadge } from '@/components/ui/Badge';
import { PageSkeleton } from '@/components/ui/Skeleton';
import { EmptyState } from '@/components/ui/EmptyState';
import React, { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/providers/AuthProvider';
import { useTenants } from '@/providers/TenantProvider';
import { useApi } from '@/api/client';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { useAlert } from '@/components/ui/Alert';
import { formatCredits } from '@/utils/format';
import { ArrowPathIcon } from '@heroicons/react/24/outline';
import { cn } from '@/utils/cn';
import { ServerPageCrumb } from './ServerPageCrumb';

type SnapshotState = Awaited<ReturnType<ReturnType<typeof useApi>['servers']['snapshotsGet']>>;

export function SnapshotsPage() {
  const { serverId } = useParams<{ serverId: string }>();
  const { token } = useAuth();
  const { selectedTenantId, tenants } = useTenants();
  const api = useApi(useCallback(() => token, [token]));
  const { notify } = useAlert();
  const [state, setState] = useState<SnapshotState | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [confirmAction, setConfirmAction] = useState<{ id: string; action: 'restore' | 'delete' } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const isOwner = tenants.find((tenant) => tenant.id === selectedTenantId)?.role === 'owner';

  const load = useCallback(async () => {
    if (!selectedTenantId || !serverId) return;
    setLoading(true);
    try {
      setState(await api.servers.snapshotsGet(selectedTenantId, serverId));
      setError(null);
    } catch (cause) {
      setError((cause as Error).message || 'Could not load snapshots');
    } finally {
      setLoading(false);
    }
  }, [api.servers, selectedTenantId, serverId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function run(label: string, action: () => Promise<unknown>, message: string) {
    setBusy(label);
    try {
      await action();
      await load();
      notify({ type: 'success', description: message });
    } catch (cause) {
      notify({ type: 'error', title: label, description: (cause as Error).message || 'Please try again' });
    } finally {
      setBusy(null);
    }
  }

  if (loading && !state) return <PageSkeleton title="Snapshots" layout="cards" />;
  if (error && !state) return <Card className="p-6 text-sm text-red-600">{error}</Card>;
  if (!state || !selectedTenantId || !serverId) return null;
  const tenantId = selectedTenantId;
  const id = serverId;

  return (
    <div className="space-y-6">
      <ServerPageCrumb
        group="server"
        section="Snapshots"
        actions={
          <div className="flex w-full items-center justify-end gap-2 sm:w-auto">
            <Button
              variant="ghost"
              size="md"
              onClick={() => void load()}
              disabled={loading}
              aria-label="Refresh snapshots"
            >
              <ArrowPathIcon className={cn('h-4 w-4', loading && 'animate-spin')} />
            </Button>
          </div>
        }
      />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-neutral-900 dark:text-neutral-100">Snapshots</h1>
          <p className="text-sm text-neutral-600 dark:text-neutral-400">Create and manage snapshots for this server.</p>
        </div>
        <div className="flex items-center gap-2 w-full sm:w-auto">
          <Button
            className="w-full sm:w-auto"
            onClick={() => setCreateOpen(true)}
            disabled={!state.configured || !!busy || state.used >= state.limit}
            isLoading={busy === 'Create snapshot'}
          >
            Create snapshot
          </Button>
        </div>
      </div>
      {!state.configured && (
        <Card className="p-5 text-sm text-neutral-600 dark:text-neutral-400">Snapshots are currently unavailable.</Card>
      )}
      <Card className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-semibold tracking-tight text-neutral-900 dark:text-neutral-100">
              Daily automatic snapshot
            </h2>
            <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-400">
              {formatCredits(state.dailyPriceCents)} credits per day, charged when a snapshot starts. Runs at{' '}
              {String(state.hourUtc).padStart(2, '0')}:00 UTC when a slot is free.
            </p>
            {state.pausedReason && (
              <p className="mt-2 text-sm text-amber-600 dark:text-amber-400">{state.pausedReason}</p>
            )}
          </div>
          {isOwner &&
            (state.enabled ? (
              <Button
                variant="secondary"
                disabled={!!busy}
                isLoading={busy === 'Disable daily snapshots'}
                onClick={() =>
                  void run(
                    'Disable daily snapshots',
                    () => api.servers.snapshotsDisable(tenantId, id),
                    'Daily snapshots disabled.',
                  )
                }
              >
                Disable
              </Button>
            ) : (
              <Button
                variant="secondary"
                disabled={!state.configured || !!busy}
                isLoading={busy === 'Enable daily snapshots'}
                onClick={() =>
                  void run(
                    'Enable daily snapshots',
                    () => api.servers.snapshotsEnable(tenantId, id),
                    'Daily snapshots enabled.',
                  )
                }
              >
                Enable
              </Button>
            ))}
        </div>
      </Card>
      <TableShell
        title="Saved snapshots"
        description={
          <Link to="/team/snapshots" className="underline underline-offset-4">
            View your team's complete snapshot library
          </Link>
        }
      >
        {state.items.length === 0 ? (
          <EmptyState embedded title="No snapshots yet" />
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="text-neutral-500">
              <tr>
                {['Snapshot', 'Size', 'Status', ''].map((heading) => (
                  <th key={heading} className="px-4 py-3 font-medium">
                    {heading}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {state.items.map((item) => (
                <tr key={item.id} className="border-t border-neutral-200 dark:border-neutral-800">
                  <td className="px-4 py-3">
                    <p className="font-medium">{item.name}</p>
                    <p className="mt-1 text-xs text-neutral-500">{new Date(item.createdAt).toLocaleString()}</p>
                  </td>
                  <td className="px-4 py-3">{item.sizeBytes ? `${(item.sizeBytes / 1048576).toFixed(1)} MiB` : '—'}</td>
                  <td className="px-4 py-3">
                    <StatusBadge status={item.status} />
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex gap-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={item.status !== 'completed' || !!busy}
                        onClick={() =>
                          void run(
                            'Download snapshot',
                            async () => {
                              const result = await api.servers.snapshotDownloadUrl(tenantId, id, item.id);
                              window.open(result.url, '_blank', 'noopener,noreferrer');
                            },
                            'Download opened.',
                          )
                        }
                      >
                        Download
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={item.status !== 'completed' || !!busy}
                        onClick={() => setConfirmAction({ id: item.id, action: 'restore' })}
                      >
                        Restore
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={item.status === 'processing' || !!busy}
                        onClick={() => setConfirmAction({ id: item.id, action: 'delete' })}
                      >
                        Delete
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </TableShell>
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create offsite snapshot"
        footer={
          <ModalFooter>
            <Button variant="ghost" data-dialog-cancel="true" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={state.used >= state.limit}
              isLoading={busy === 'Create snapshot'}
              onClick={() =>
                void run(
                  'Create snapshot',
                  async () => {
                    await api.servers.snapshotsCreate(tenantId, id);
                    setCreateOpen(false);
                  },
                  'Snapshot started.',
                )
              }
            >
              Create snapshot
            </Button>
          </ModalFooter>
        }
      >
        <p className="text-sm text-neutral-500">
          Your team is using {state.used} of {state.limit} shared snapshot slots. This snapshot will stay in your team's
          library if you choose to keep it when deleting the server.
        </p>
        <Link to="/account?tab=resources" className="mt-3 inline-block text-sm underline underline-offset-4">
          Manage team storage
        </Link>
      </Modal>
      <Modal
        open={!!confirmAction}
        onClose={() => setConfirmAction(null)}
        title={confirmAction?.action === 'restore' ? 'Restore snapshot' : 'Delete snapshot'}
        footer={
          <ModalFooter>
            <Button variant="ghost" data-dialog-cancel="true" onClick={() => setConfirmAction(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              isLoading={!!busy}
              onClick={() => {
                if (!confirmAction) return;
                const choice = confirmAction;
                void run(
                  'Snapshot',
                  async () => {
                    if (choice.action === 'restore') await api.servers.snapshotRestore(tenantId, id, choice.id);
                    else await api.servers.snapshotDelete(tenantId, id, choice.id);
                    setConfirmAction(null);
                  },
                  choice.action === 'restore' ? 'Restore started.' : 'Snapshot deleted.',
                );
              }}
            >
              {confirmAction?.action === 'restore' ? 'Restore files' : 'Delete snapshot'}
            </Button>
          </ModalFooter>
        }
      >
        <p className="text-sm text-neutral-500">
          {confirmAction?.action === 'restore'
            ? 'Stop your server first. Its current files will be permanently replaced by this snapshot.'
            : 'This permanently deletes the offsite snapshot and releases its team slot.'}
        </p>
      </Modal>
    </div>
  );
}
