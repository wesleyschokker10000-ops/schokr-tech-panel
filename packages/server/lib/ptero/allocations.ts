import type { PteroHttp } from './http';
import type { PteroAllocationAttributes, PteroClient, PteroItemResponse, PteroListResponse } from './types';

export function createAllocationOps(
  http: PteroHttp,
): Pick<
  PteroClient,
  'listServerAllocations' | 'createServerAllocation' | 'setPrimaryServerAllocation' | 'deleteServerAllocation'
> {
  const { clientGet, clientPost, clientDelete } = http;

  return {
    async listServerAllocations(serverIdentifier: string) {
      // Pterodactyl Client API: GET /api/client/servers/:identifier/network/allocations
      const json = await clientGet<PteroListResponse<PteroAllocationAttributes>>(
        `/servers/${serverIdentifier}/network/allocations`,
      );
      const data = Array.isArray(json?.data) ? json.data : [];
      return data.map((entry) => {
        const a: Partial<PteroAllocationAttributes> = entry?.attributes ?? {};
        return {
          id: Number(a.id ?? 0),
          ip: String(a.ip ?? a.ip_address ?? a.address ?? ''),
          ipAlias: a.ip_alias != null ? String(a.ip_alias) : null,
          port: Number(a.port ?? 0),
          notes: a.notes != null ? String(a.notes) : null,
          isDefault: Boolean(a.is_default ?? a.primary ?? a.assigned),
        };
      });
    },
    async createServerAllocation(serverIdentifier: string) {
      return clientPost<PteroItemResponse<PteroAllocationAttributes>>(
        `/servers/${serverIdentifier}/network/allocations`,
        {},
      );
    },
    async setPrimaryServerAllocation(serverIdentifier: string, allocationId: number) {
      await clientPost(`/servers/${serverIdentifier}/network/allocations/${allocationId}/primary`, {});
    },
    async deleteServerAllocation(serverIdentifier: string, allocationId: number) {
      await clientDelete(`/servers/${serverIdentifier}/network/allocations/${allocationId}`);
    },
  };
}
