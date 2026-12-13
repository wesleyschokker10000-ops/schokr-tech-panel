import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useApi } from '@/api/client';
import type { AdminServer } from '@/api/domains/admin';
import { useAuth } from '@/providers/AuthProvider';
import { Card } from '@/components/ui/Card';
import { Badge, StatusBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { SideSheet } from '@/components/ui/SideSheet';
import { Label } from '@/components/ui/Label';
import { ValidatedInput, ValidatedTextarea } from '@/components/ui/ValidatedInput';
import { useAlert } from '@/components/ui/Alert';
import { Header, LoadState, Pager, Search, tableClass, useAdminData, gib } from './shared';
import { ReasonDialog } from './ReasonDialog';
export function Servers() {
  const { token } = useAuth();
  const api = useApi(useCallback(() => token, [token]));
  const [params] = useSearchParams();
  const [search, setSearch] = useState(params.get('q') || '');
  const [q, setQ] = useState(search);
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<AdminServer | null>(null);
  const [limits, setLimits] = useState<AdminServer | null>(null);
  useEffect(() => {
    const t = setTimeout(() => {
      setQ(search);
      setPage(1);
    }, 250);
    return () => clearTimeout(t);
  }, [search]);
  const data = useAdminData(`servers-${page}-${q}`, () => api.admin.servers(page, q));
  return (
    <div className="space-y-6">
      <Header
        title="Servers"
        description="Review server limits, ownership, and availability across all teams."
        loading={data.loading}
        onRefresh={data.refresh}
      />
      <Search value={search} onChange={setSearch} placeholder="Search servers or owners" />
      <LoadState loading={!data.data && data.loading} error={data.error} retry={data.refresh} />
      {data.data && !data.data.panelAvailable && (
        <p role="status" className="text-sm text-amber-600 dark:text-amber-400">
          Panel status is unavailable. Controls are disabled until it reconnects.
        </p>
      )}
      {data.data &&
        (data.data.items.length ? (
          <Card className="overflow-hidden border border-neutral-200 dark:border! dark:border-neutral-800">
            <div className="overflow-x-auto">
              <table className={tableClass}>
                <thead>
                  <tr>
                    <th>Server</th>
                    <th>Owner</th>
                    <th>State</th>
                    <th>RAM / disk / CPU</th>
                    <th>
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {data.data.items.map((s) => (
                    <tr key={s.id}>
                      <td>
                        <p className="font-medium">{s.name}</p>
                        <p className="mt-0.5 font-mono text-xs text-neutral-500">{s.pteroIdentifier}</p>
                      </td>
                      <td>
                        <Link className="hover:text-brand" to={`/admin/users?user=${s.ownerId}`}>
                          {s.owner}
                        </Link>
                        <p className="text-xs text-neutral-500">{s.teamName}</p>
                      </td>
                      <td>
                        <StatusBadge status={s.status} />
                      </td>
                      <td className="whitespace-nowrap font-mono text-xs">
                        {gib(s.memoryMb)} / {gib(s.diskMb)} / {s.cpuPercent}%
                      </td>
                      <td>
                        <div className="flex justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={['unavailable', 'missing', 'installing', 'transferring'].includes(s.status)}
                            onClick={() => setLimits(s)}
                          >
                            Edit limits
                          </Button>
                          <Button
                            variant="secondary"
                            size="sm"
                            disabled={!['ready', 'suspended'].includes(s.status)}
                            onClick={() => setSelected(s)}
                          >
                            {s.status === 'suspended' ? 'Unsuspend' : 'Suspend'}
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pager page={page} total={data.data.total} loading={data.loading} onChange={setPage} />
          </Card>
        ) : (
          <EmptyState title="No servers found" description="Try another server name or owner." />
        ))}
      <ReasonDialog
        open={!!selected}
        title={selected?.status === 'suspended' ? 'Unsuspend server' : 'Suspend server'}
        description={selected ? `${selected.name} · ${selected.owner}` : ''}
        onClose={() => setSelected(null)}
        destructive={selected?.status !== 'suspended'}
        onConfirm={(reason) => api.admin.serverSuspension(selected!.id, selected!.status !== 'suspended', reason)}
        onSuccess={() => {
          void data.refresh();
        }}
      />
      {limits && <LimitsSheet key={limits.id} server={limits} close={() => setLimits(null)} changed={data.refresh} />}
    </div>
  );
}
function LimitsSheet({ server, close, changed }: { server: AdminServer; close: () => void; changed: () => void }) {
  const { token } = useAuth();
  const api = useApi(useCallback(() => token, [token]));
  const { notify } = useAlert();
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState('');
  const [values, setValues] = useState({
    memoryMb: String(server.memoryMb),
    diskMb: String(server.diskMb),
    cpuPercent: String(server.cpuPercent),
  });
  return (
    <SideSheet
      open
      title="Server limits"
      onClose={close}
      closeDisabled={busy}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" className="mr-auto" disabled={busy} onClick={close}>
            Cancel
          </Button>
          <Button type="submit" form="admin-server-limits" isLoading={busy} disabled={busy || reason.trim().length < 8}>
            Save limits
          </Button>
        </div>
      }
    >
      <div className="space-y-5 p-4 pt-12">
        <div>
          <h2 className="text-lg font-semibold">{server.name}</h2>
          <p className="mt-1 text-sm text-neutral-500">These limits must fit within the team’s resource pool.</p>
        </div>
        <Badge>{server.teamName}</Badge>
        <form
          id="admin-server-limits"
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            if (busy) return;
            setBusy(true);
            try {
              await api.admin.serverResources(server.id, {
                memoryMb: Number(values.memoryMb),
                diskMb: Number(values.diskMb),
                cpuPercent: Number(values.cpuPercent),
                reason: reason.trim(),
              });
              notify({ type: 'success', description: 'Server limits updated.' });
              changed();
              close();
            } catch (error) {
              notify({
                type: 'error',
                description: error instanceof Error ? error.message : 'Unable to update limits.',
              });
            } finally {
              setBusy(false);
            }
          }}
        >
          {(
            [
              ['memoryMb', 'RAM (MiB)'],
              ['diskMb', 'Disk (MiB)'],
              ['cpuPercent', 'CPU (%)'],
            ] as const
          ).map(([key, label]) => (
            <div key={key}>
              <Label htmlFor={'admin-limit-' + key}>{label}</Label>
              <ValidatedInput
                id={'admin-limit-' + key}
                type="number"
                required
                min={1}
                max={10000000}
                step="1"
                value={values[key]}
                onChange={(e) => setValues((v) => ({ ...v, [key]: e.target.value }))}
                disabled={busy}
              />
            </div>
          ))}
          <div>
            <Label htmlFor="admin-limit-reason">Reason</Label>
            <ValidatedTextarea
              id="admin-limit-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              required
              minLength={8}
              maxLength={512}
              disabled={busy}
            />
          </div>
        </form>
      </div>
    </SideSheet>
  );
}
