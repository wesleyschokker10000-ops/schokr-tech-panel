import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/providers/AuthProvider';
import { useTenants } from '@/providers/TenantProvider';
import { useApi } from '@/api/client';
import type { ExtraResources } from '@/api/domains/billing';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { TableShell } from '@/components/ui/TableShell';
import { PageSkeleton } from '@/components/ui/Skeleton';
import { EmptyState } from '@/components/ui/EmptyState';
import { ArchiveBoxIcon } from '@heroicons/react/24/outline';
import Modal, { ModalFooter } from '@/components/ui/Modal';
import { formatCredits } from '@/utils/format';
import { useAlert } from '@/components/ui/Alert';

export function ExtraResourcesPanel() {
  const { token } = useAuth();
  const { selectedTenantId, tenants } = useTenants();
  const api = useApi(useCallback(() => token, [token]));
  const { notify } = useAlert();
  const [data, setData] = useState<ExtraResources | null>(null);
  const [error, setError] = useState('');
  const [purchase, setPurchase] = useState<'snapshots' | 'allocations' | null>(null);
  const [busy, setBusy] = useState(false);
  const owner = tenants.find((t) => t.id === selectedTenantId)?.role === 'owner';
  const load = useCallback(async () => {
    if (!selectedTenantId) return;
    setData(await api.billing.extras(selectedTenantId));
  }, [api, selectedTenantId]);
  useEffect(() => {
    setData(null);
    void load().catch((e: Error) => setError(e.message));
  }, [load]);
  async function buy() {
    if (!selectedTenantId || !purchase) return;
    setBusy(true);
    try {
      if (purchase === 'snapshots') await api.billing.buySnapshotSlot(selectedTenantId);
      else await api.store.buyAllocationSlots(selectedTenantId, 1);
      await load();
      setPurchase(null);
      notify({ type: 'success', title: 'Team resources updated' });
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
      <PageSkeleton title="Extra resources" layout="cards" />
    );
  return (
    <div className="space-y-6">
      <p className="text-sm text-neutral-500">
        Shared by your selected team. Assign allocations to any server; keep offsite snapshots even after deleting their
        original server.
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Offsite snapshots</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-semibold">
              {data.snapshots.used}{' '}
              <span className="text-sm font-normal text-neutral-500">of {data.snapshots.limit} stored</span>
            </p>
            <p className="my-3 text-sm text-neutral-500">
              {data.snapshots.plus
                ? '20 stored snapshots and automatic snapshots included with Plus.'
                : 'Three shared slots included. Extra slots are a one-time purchase.'}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="secondary"
                onClick={() => setPurchase('snapshots')}
                disabled={!owner || data.snapshots.plus || data.snapshots.limit >= 100}
              >
                Add snapshot slot
              </Button>
              <Link to="/team/snapshots" className="self-center text-sm font-medium underline underline-offset-4">
                View snapshots
              </Link>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Extra allocations</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-semibold">
              {data.allocations.available}{' '}
              <span className="text-sm font-normal text-neutral-500">
                unassigned · {data.allocations.purchased} purchased
              </span>
            </p>
            <p className="my-3 text-sm text-neutral-500">
              {data.allocations.includedPerServer
                ? 'Plus includes 10 extra allocations per server. Purchased slots remain in your team pool.'
                : 'Buy extra ports once, then assign or release them from a server’s Network page.'}
            </p>
            <Button
              variant="secondary"
              onClick={() => setPurchase('allocations')}
              disabled={!owner || !!data.allocations.includedPerServer}
            >
              Add allocation slot
            </Button>
          </CardContent>
        </Card>
      </div>
      <TableShell
        title="Server usage"
        description="Purchased allocation slots return to the team when a server is deleted."
      >
        {data.servers.length ? (
          <table className="w-full text-left text-sm">
            <thead className="text-neutral-500">
              <tr>
                <th className="px-4 py-3 font-medium">Server</th>
                <th className="px-4 py-3 font-medium">Allocation slots</th>
                <th className="px-4 py-3 font-medium">Snapshots</th>
              </tr>
            </thead>
            <tbody>
              {data.servers.map((s) => (
                <tr key={s.id} className="border-t border-neutral-200 dark:border-neutral-800">
                  <td className="px-4 py-3">
                    <Link to={`/server/${s.id}`} className="font-medium hover:underline">
                      {s.name}
                    </Link>
                  </td>
                  <td className="px-4 py-3">{Math.max(s.extraAllocationSlots, data.allocations.includedPerServer)}</td>
                  <td className="px-4 py-3">{s.snapshots}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <EmptyState
            embedded
            icon={<ArchiveBoxIcon className="size-5" />}
            title="No resources assigned"
            description="Create a server to start using your team's resources."
          />
        )}
      </TableShell>
      <Modal
        open={!!purchase}
        onClose={() => setPurchase(null)}
        title={purchase === 'snapshots' ? 'Add snapshot storage' : 'Add allocation slot'}
        footer={
          <ModalFooter>
            <Button variant="ghost" data-dialog-cancel="true" onClick={() => setPurchase(null)}>
              Cancel
            </Button>
            <Button isLoading={busy} onClick={() => void buy()}>
              Buy slot
            </Button>
          </ModalFooter>
        }
      >
        <p className="text-sm text-neutral-500">
          Add one shared {purchase === 'snapshots' ? 'snapshot' : 'allocation'} slot to your team for{' '}
          {formatCredits(purchase === 'snapshots' ? data.snapshots.priceCents : 3375)} credits. This is a one-time
          purchase.
        </p>
      </Modal>
    </div>
  );
}
