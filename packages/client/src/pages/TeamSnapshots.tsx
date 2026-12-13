import { ServerPageCrumb } from '@/pages/server/ServerPageCrumb';
import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/providers/AuthProvider';
import { useTenants } from '@/providers/TenantProvider';
import { useApi } from '@/api/client';
import type { TeamSnapshot } from '@/api/domains/billing';
import { Button } from '@/components/ui/Button';
import { StatusBadge } from '@/components/ui/Badge';
import { TableShell } from '@/components/ui/TableShell';
import { PageSkeleton } from '@/components/ui/Skeleton';
import { EmptyState } from '@/components/ui/EmptyState';
import { Select } from '@/components/ui/Select';
import { ArchiveBoxIcon } from '@heroicons/react/24/outline';
import { useAlert } from '@/components/ui/Alert';
import Modal, { ModalFooter } from '@/components/ui/Modal';

export default function TeamSnapshotsPage() {
  const { token } = useAuth();
  const { selectedTenantId, tenants } = useTenants();
  const api = useApi(useCallback(() => token, [token]));
  const { notify } = useAlert();
  const [data, setData] = useState<Awaited<ReturnType<typeof api.billing.snapshots>> | null>(null);
  const [servers, setServers] = useState<Array<{ id: string; name: string }>>([]);
  const [error, setError] = useState('');
  const [target, setTarget] = useState('');
  const [restore, setRestore] = useState<TeamSnapshot | null>(null);
  const [remove, setRemove] = useState<TeamSnapshot | null>(null);
  const [busy, setBusy] = useState(false);
  const owner = tenants.find((t) => t.id === selectedTenantId)?.role === 'owner';
  const load = useCallback(async () => {
    if (!selectedTenantId) return;
    const [list, s] = await Promise.all([api.billing.snapshots(selectedTenantId), api.servers.list(selectedTenantId)]);
    setData(list);
    setServers(s.items);
  }, [api, selectedTenantId]);
  useEffect(() => {
    setData(null);
    void load().catch((e: Error) => setError(e.message));
  }, [load]);
  useEffect(() => {
    if (!data?.items.some((s) => s.status === 'processing')) return;
    const timer = window.setInterval(() => {
      void load().catch(() => {});
    }, 10000);
    return () => clearInterval(timer);
  }, [data, load]);
  async function action(fn: () => Promise<unknown>, message?: string) {
    setBusy(true);
    try {
      await fn();
      await load();
      if (message) notify({ type: 'success', description: message });
      setRemove(null);
      setRestore(null);
    } catch (cause) {
      notify({ type: 'error', description: (cause as Error).message });
    } finally {
      setBusy(false);
    }
  }
  if (!data)
    return error ? (
      <p role="alert" className="text-sm text-red-600">
        {error}
      </p>
    ) : (
      <PageSkeleton title="Snapshots" layout="table" />
    );
  return (
    <div className="space-y-6">
      <ServerPageCrumb group="Team" section="Snapshots" />
      <div>
        <h1 className="text-xl font-semibold">Snapshots</h1>
        <p className="mt-1 text-sm text-neutral-500">
          Your team's offsite snapshot library. Restore to any server in this team.
        </p>
      </div>
      <TableShell
        title={`${data.used} of ${data.limit} snapshots stored`}
        description="Snapshots kept after a server is deleted remain available here."
        actions={
          <Link to="/account?tab=resources" className="text-sm font-medium underline underline-offset-4">
            Manage storage
          </Link>
        }
      >
        {data.items.length ? (
          <table className="w-full text-left text-sm">
            <thead className="text-neutral-500">
              <tr>
                {['Snapshot', 'Original server', 'Size', 'Status', ''].map((s) => (
                  <th key={s} className="px-4 py-3 font-medium">
                    {s}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.items.map((s) => (
                <tr key={s.id} className="border-t border-neutral-200 dark:border-neutral-800">
                  <td className="px-4 py-3">
                    <p className="font-medium">{s.name}</p>
                    <p className="mt-1 text-xs text-neutral-500">{new Date(s.createdAt).toLocaleString()}</p>
                  </td>
                  <td className="px-4 py-3">
                    {s.serverId ? (
                      <Link to={`/server/${s.serverId}/snapshots`} className="hover:underline">
                        {s.serverName}
                      </Link>
                    ) : (
                      <span>
                        {s.serverName}
                        <span className="block text-xs text-neutral-500">Server deleted</span>
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 tabular-nums">
                    {s.sizeBytes ? `${(s.sizeBytes / 1024 ** 2).toFixed(1)} MiB` : '—'}
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge status={s.status} />
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex gap-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busy || s.status !== 'completed'}
                        onClick={() =>
                          void action(async () => {
                            if (selectedTenantId)
                              window.open(
                                (await api.billing.snapshotDownload(selectedTenantId, s.id)).url,
                                '_blank',
                                'noopener,noreferrer',
                              );
                          })
                        }
                      >
                        Download
                      </Button>
                      {owner && (
                        <>
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={busy || s.status !== 'completed' || !servers.length}
                            onClick={() => {
                              setRestore(s);
                              setTarget(s.serverId || servers[0]?.id || '');
                            }}
                          >
                            Restore
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={busy || s.status === 'processing'}
                            onClick={() => setRemove(s)}
                          >
                            Delete
                          </Button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <EmptyState
            embedded
            icon={<ArchiveBoxIcon className="size-5" />}
            title="No offsite snapshots yet"
            description="Create a snapshot from one of your servers. It will appear here once stored."
          />
        )}
      </TableShell>
      <Modal
        open={!!restore}
        onClose={() => setRestore(null)}
        title="Restore snapshot"
        subtitle="This replaces the target server's current files."
        footer={
          <ModalFooter>
            <Button variant="ghost" data-dialog-cancel="true" onClick={() => setRestore(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              isLoading={busy}
              disabled={!target}
              onClick={() =>
                void action(
                  () => api.servers.snapshotRestore(selectedTenantId!, target, restore!.id),
                  'Restore started. Keep the server stopped until restoration completes.',
                )
              }
            >
              Restore files
            </Button>
          </ModalFooter>
        }
      >
        <p className="mb-4 text-sm text-neutral-500">
          Stop your target server first. Its files will be permanently replaced by this snapshot.
        </p>
        <Select value={target} onChange={setTarget} options={servers.map((s) => ({ value: s.id, label: s.name }))} />
      </Modal>
      <Modal
        open={!!remove}
        onClose={() => setRemove(null)}
        title="Delete snapshot"
        footer={
          <ModalFooter>
            <Button variant="ghost" data-dialog-cancel="true" onClick={() => setRemove(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              isLoading={busy}
              onClick={() =>
                void action(() => api.billing.snapshotDelete(selectedTenantId!, remove!.id), 'Snapshot deleted.')
              }
            >
              Delete snapshot
            </Button>
          </ModalFooter>
        }
      >
        <p className="text-sm text-neutral-500">
          This permanently deletes this snapshot from offsite storage and releases its team slot.
        </p>
      </Modal>
    </div>
  );
}
