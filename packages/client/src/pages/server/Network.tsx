import { HiddenPumpkin } from '@/components/halloween/HiddenPumpkin';
import { Badge } from '@/components/ui/Badge';
import { PageSkeleton } from '@/components/ui/Skeleton';
import { EmptyState } from '@/components/ui/EmptyState';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '@/providers/AuthProvider';
import { useTenants } from '@/providers/TenantProvider';
import { useDataCache } from '@/providers/DataCacheProvider';
import { useApi } from '@/api/client';
import type { ServerSummary } from '@/api/client';
import { useAlert } from '@/components/ui/Alert';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import Modal, { ModalFooter } from '@/components/ui/Modal';
import { ArrowLeftIcon, ArrowPathIcon, TrashIcon } from '@heroicons/react/24/outline';
import { cn } from '@/utils/cn';
import { ServerPageCrumb } from './ServerPageCrumb';
type NetworkAllocation = {
  id: number;
  ip: string;
  ipAlias: string | null;
  port: number;
  notes: string | null;
  isPrimary: boolean;
  displayHost: string;
  displayAddress: string;
};
export function NetworkPage() {
  const { serverId } = useParams<{
    serverId: string;
  }>();
  const navigate = useNavigate();
  const { selectedTenantId, tenants } = useTenants();
  const { cache } = useDataCache();
  const { token } = useAuth();
  const getToken = useCallback(() => token, [token]);
  const api = useApi(getToken);
  const { notify } = useAlert();
  const [allocations, setAllocations] = useState<NetworkAllocation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [updatingId, setUpdatingId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [, setServer] = useState<ServerSummary | null>(null);
  const [slots, setSlots] = useState<{
    included?: number;
    purchased: number;
    available: number;
    assigned: number;
    limit: number;
    priceCents: number;
  } | null>(null);
  const [updatingSlots, setUpdatingSlots] = useState(false);

  const [confirmSlot, setConfirmSlot] = useState(false);
  const isOwner = tenants.find((tenant) => tenant.id === selectedTenantId)?.role === 'owner';
  const loadAllocations = useCallback(async () => {
    if (!selectedTenantId || !serverId) return;
    setLoading(true);
    setError(null);
    try {
      const response = await api.servers.networkAllocations(selectedTenantId, serverId);
      setAllocations(response.items ?? []);
      setSlots(response.slots);

      // Use cached server details for the breadcrumb
      const cachedServers: ServerSummary[] = cache.servers[selectedTenantId] || [];
      const foundServer = cachedServers.find((s) => s.id === serverId);
      if (foundServer) {
        setServer(foundServer);
      }
    } catch (err) {
      setError((err as Error)?.message || 'Failed to load network allocations');
    } finally {
      setLoading(false);
    }
  }, [api.servers, selectedTenantId, serverId, cache]);
  useEffect(() => {
    void loadAllocations();
  }, [loadAllocations]);
  const handleRefresh = useCallback(() => {
    void loadAllocations();
  }, [loadAllocations]);
  const handleCreateAllocation = useCallback(async () => {
    if (!selectedTenantId || !serverId) return;
    setCreating(true);
    try {
      const response = await api.servers.createNetworkAllocation(selectedTenantId, serverId);
      setAllocations(response.items ?? []);
      setConfirmSlot(false);
      notify({
        type: 'success',
        description: 'Allocation created',
      });
    } catch (err) {
      notify({
        type: 'error',
        title: 'Allocation failed',
        description: (err as Error)?.message || 'Unable to create allocation',
      });
    } finally {
      setCreating(false);
    }
  }, [api.servers, notify, selectedTenantId, serverId]);
  const handleAssignSlots = useCallback(
    async (assigned: number) => {
      if (!selectedTenantId || !serverId) return;
      setUpdatingSlots(true);
      try {
        await api.servers.assignAllocationSlots(selectedTenantId, serverId, assigned);
        await loadAllocations();
        notify({
          type: 'success',
          description: 'Allocation limit updated.',
        });
      } catch (err) {
        notify({
          type: 'error',
          title: 'Update failed',
          description: (err as Error)?.message || 'Could not update allocation limit',
        });
      } finally {
        setUpdatingSlots(false);
      }
    },
    [api, selectedTenantId, serverId, loadAllocations, notify],
  );
  const handleSetPrimary = useCallback(
    async (allocationId: number) => {
      if (!selectedTenantId || !serverId) return;
      setUpdatingId(allocationId);
      try {
        const response = await api.servers.setPrimaryNetworkAllocation(selectedTenantId, serverId, allocationId);
        setAllocations(response.items ?? []);
        notify({
          type: 'success',
          description: 'Primary allocation updated',
        });
      } catch (err) {
        notify({
          type: 'error',
          title: 'Update failed',
          description: (err as Error)?.message || 'Unable to set primary allocation',
        });
      } finally {
        setUpdatingId(null);
      }
    },
    [api.servers, notify, selectedTenantId, serverId],
  );
  const hasAllocations = useMemo(() => allocations.length > 0, [allocations]);
  const handleDeleteAllocation = useCallback(
    async (allocation: NetworkAllocation) => {
      if (!selectedTenantId || !serverId) return;
      if (allocation.isPrimary) {
        notify({
          type: 'error',
          title: 'Delete blocked',
          description: 'The primary allocation cannot be deleted. Set another allocation as primary first.',
        });
        return;
      }
      setDeletingId(allocation.id);
      try {
        const response = await api.servers.deleteNetworkAllocation(selectedTenantId, serverId, allocation.id);
        setAllocations(response.items ?? []);
        notify({
          type: 'success',
          description: 'Allocation deleted',
        });
      } catch (err) {
        notify({
          type: 'error',
          title: 'Delete failed',
          description: (err as Error)?.message || 'Unable to delete allocation',
        });
      } finally {
        setDeletingId(null);
      }
    },
    [api.servers, notify, selectedTenantId, serverId],
  );
  if (!selectedTenantId) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Select a team</CardTitle>
        </CardHeader>
      </Card>
    );
  }
  if (loading) {
    return <PageSkeleton title="Network" layout="table" />;
  }
  if (error) {
    return (
      <div className="mx-auto flex max-w-lg flex-col items-center gap-4 text-center">
        <div className="space-y-2">
          <h2 className="text-lg font-semibold text-neutral-900 dark:text-neutral-100">
            Unable to load network allocations
          </h2>
          <p className="text-sm text-neutral-600 dark:text-neutral-300">{error}</p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Button size="md" variant="ghost" onClick={handleRefresh}>
            <ArrowPathIcon className={cn('h-4 w-4', loading && 'animate-spin')} />
            <span className="ml-2">Try again</span>
          </Button>
          <Button variant="ghost" onClick={() => navigate('/servers')}>
            <ArrowLeftIcon className="mr-2 h-4 w-4" />
            Back to servers
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div className="space-y-6">
      <ServerPageCrumb
        group="server"
        section="Network"
        actions={
          <div className="flex w-full items-center justify-end gap-2 sm:w-auto">
            <Button size="md" variant="ghost" onClick={handleRefresh} aria-label="Refresh network allocations">
              <ArrowPathIcon className={cn('h-4 w-4', loading && 'animate-spin')} />
            </Button>
          </div>
        }
      />

      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-neutral-900 dark:text-neutral-100">Network</h1>
          <p className="text-sm text-neutral-600 dark:text-neutral-400">
            Manage IP and port allocations for this server.
          </p>
        </div>
        <div className="flex items-center gap-2 w-full sm:w-auto">
          <Button size="md" onClick={() => setConfirmSlot(true)} isLoading={creating} className="w-full sm:w-auto">
            New allocation
          </Button>
        </div>
      </div>

      <Modal
        open={confirmSlot}
        onClose={() => setConfirmSlot(false)}
        title="Add allocation"
        footer={
          <ModalFooter>
            <Button variant="ghost" data-dialog-cancel="true" onClick={() => setConfirmSlot(false)}>
              Cancel
            </Button>
            <Button
              isLoading={creating}
              disabled={!slots || allocations.length >= slots.limit}
              onClick={() => void handleCreateAllocation()}
            >
              Add allocation
            </Button>
          </ModalFooter>
        }
      >
        <div className="space-y-4 text-sm">
          <p className="text-neutral-500">
            {allocations.length} of {slots?.limit || 1} allocations in use on this server.{' '}
            {slots?.included
              ? 'Plus includes 10 extra allocations per server.'
              : `${slots?.available || 0} unassigned slots in your team's pool.`}
          </p>
          {isOwner && slots && (
            <div className="flex flex-wrap items-center gap-2">
              {slots.available > 0 && !slots.included && (
                <Button
                  variant="secondary"
                  isLoading={updatingSlots}
                  onClick={() => void handleAssignSlots(slots.assigned + 1)}
                >
                  Assign team slot
                </Button>
              )}
              {slots.assigned > 0 && allocations.length <= Math.max(slots.included || 0, slots.assigned - 1) + 1 && (
                <Button
                  variant="secondary"
                  isLoading={updatingSlots}
                  onClick={() => void handleAssignSlots(slots.assigned - 1)}
                >
                  Return slot to team
                </Button>
              )}
              <Link to="/account?tab=resources" className="font-medium underline underline-offset-4">
                Manage team resources
              </Link>
            </div>
          )}
        </div>
      </Modal>
      {/* Table */}
      <div className="relative isolate overflow-hidden rounded-lg border border-neutral-200 bg-neutral-100 p-0.5 dark:border-neutral-800 dark:bg-neutral-900/40">
        <div className="overflow-hidden">
          <table className="min-w-full table-fixed border-separate border-spacing-0">
            <colgroup>
              <col
                style={{
                  width: '36%',
                }}
              />
              <col
                style={{
                  width: '21%',
                }}
              />
              <col
                style={{
                  width: '21%',
                }}
              />
              <col
                style={{
                  width: '22%',
                }}
              />
            </colgroup>
            <thead className="bg-neutral-100 dark:bg-transparent">
              <tr>
                <th className="pl-6 pr-6 py-2 text-left text-xs font-medium text-neutral-500 dark:text-neutral-400 tracking-tight">
                  Address
                </th>
                <th className="pl-6 pr-6 py-2 text-left text-xs font-medium text-neutral-500 dark:text-neutral-400 tracking-tight">
                  Host
                </th>
                <th className="pl-6 pr-6 py-2 text-left text-xs font-medium text-neutral-500 dark:text-neutral-400 tracking-tight">
                  Port
                </th>
                <th className="relative px-6 py-2">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
          </table>
        </div>
        <div className="mt-0.5 rounded-md border border-neutral-200 dark:border-neutral-800 overflow-hidden dark:bg-neutral-900">
          {hasAllocations ? (
            <table className="min-w-full table-fixed border-separate border-spacing-0">
              <colgroup>
                <col
                  style={{
                    width: '36%',
                  }}
                />
                <col
                  style={{
                    width: '21%',
                  }}
                />
                <col
                  style={{
                    width: '21%',
                  }}
                />
                <col
                  style={{
                    width: '22%',
                  }}
                />
              </colgroup>
              <tbody className="bg-white dark:bg-neutral-900/50 divide-y divide-neutral-200 dark:divide-neutral-700">
                {allocations.map((allocation) => (
                  <tr key={allocation.id} className="relative">
                    <td className="pl-6 py-4 whitespace-nowrap">
                      <div className="text-sm font-medium text-neutral-900 dark:text-neutral-100 flex items-center gap-2">
                        <span className="truncate">{allocation.displayAddress}</span>
                        {allocation.isPrimary ? <Badge>Primary</Badge> : null}
                      </div>
                      <div className="mt-0.5 text-xs text-neutral-600 dark:text-neutral-400 truncate">
                        {allocation.notes || ''}
                      </div>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      <div className="text-sm text-neutral-700 dark:text-neutral-300">{allocation.displayHost}</div>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      <div className="text-sm text-neutral-700 dark:text-neutral-300 tabular-nums">
                        {allocation.port}
                      </div>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      <div className="flex items-center justify-end gap-2">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleSetPrimary(allocation.id)}
                          disabled={allocation.isPrimary}
                          isLoading={updatingId === allocation.id}
                          className="whitespace-nowrap"
                        >
                          Set primary
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleDeleteAllocation(allocation)}
                          disabled={allocation.isPrimary}
                          isLoading={deletingId === allocation.id}
                          className={cn(
                            'whitespace-nowrap text-red-600 hover:text-red-700 dark:text-red-400 dark:hover:text-red-300',
                            allocation.isPrimary &&
                              'opacity-50 cursor-not-allowed hover:text-red-600 dark:hover:text-red-400',
                          )}
                          leftIcon={<TrashIcon className="h-4 w-4" />}
                        >
                          Delete
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <EmptyState embedded title="No allocations yet"></EmptyState>
          )}
        </div>
      </div>
      <HiddenPumpkin id="moss" className="ml-auto mt-2 flex" />
    </div>
  );
}
export default NetworkPage;
