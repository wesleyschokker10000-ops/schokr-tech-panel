import type { ApiRequest } from '../transport';

/** store HTTP endpoints; authentication and response handling are shared by the transport. */
export function createStoreApi(request: ApiRequest) {
  return {
    prices: (tenantId: string) =>
      request<{ prices: { memoryMb: number; diskMb: number; cpuPercent: number; serverSlot: number } }>(
        `api/tenants/${tenantId}/store/prices`,
      ),
    purchase: (
      tenantId: string,
      body: {
        memoryMb?: number;
        diskMb?: number;
        cpuPercent?: number;
        serverSlots?: number;
        expectedCostCents?: number;
      },
    ) =>
      request<{
        ok: boolean;
        balanceCents: number;
        extras: { memoryMb: number; diskMb: number; cpuPercent: number; serverSlots: number };
      }>(`api/tenants/${tenantId}/store/purchase`, { method: 'POST', body: JSON.stringify(body) }),
    allocationSlots: (tenantId: string) =>
      request<{ purchased: number; assigned: number; available: number; priceCents: number }>(
        `api/tenants/${tenantId}/store/allocation-slots`,
      ),
    buyAllocationSlots: (tenantId: string, quantity: number, expectedCostCents?: number) =>
      request<{ ok: boolean; balanceCents: number; purchased: number; available: number }>(
        `api/tenants/${tenantId}/store/allocation-slots`,
        { method: 'POST', body: JSON.stringify({ quantity, expectedCostCents }) },
      ),
  };
}
