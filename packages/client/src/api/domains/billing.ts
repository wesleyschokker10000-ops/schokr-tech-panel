import type { ApiRequest } from '../transport';
import type { Purchase } from '../types';

/** billing HTTP endpoints; authentication and response handling are shared by the transport. */
export function createBillingApi(request: ApiRequest) {
  return {
    entitlements: (tenantId: string) => request<TeamPlan>(`api/tenants/${tenantId}/plan`),
    plan: (tenantId: string) => request<TeamPlan>(`api/tenants/${tenantId}/billing/plan`),
    syncPlan: (tenantId: string) => request<TeamPlan>(`api/tenants/${tenantId}/billing/sync`, { method: 'POST' }),
    subscribe: (tenantId: string) =>
      request<{ url: string }>(`api/tenants/${tenantId}/billing/subscribe`, { method: 'POST' }),
    portal: (tenantId: string) =>
      request<{ url: string }>(`api/tenants/${tenantId}/billing/portal`, { method: 'POST' }),
    invoices: (tenantId: string) => request<{ items: Invoice[] }>(`api/tenants/${tenantId}/billing/invoices`),
    extras: (tenantId: string) => request<ExtraResources>(`api/tenants/${tenantId}/extra-resources`),
    plusLocationGrace: (tenantId: string) =>
      request<PlusLocationGrace>(`api/tenants/${tenantId}/billing/plus-location-grace`),
    buySnapshotSlot: (tenantId: string) =>
      request<{ ok: boolean }>(`api/tenants/${tenantId}/snapshot-slots`, { method: 'POST' }),
    snapshots: (tenantId: string) =>
      request<{ limit: number; used: number; plus: boolean; items: TeamSnapshot[] }>(
        `api/tenants/${tenantId}/snapshots`,
      ),
    snapshotDownload: (tenantId: string, id: string) =>
      request<{ url: string }>(`api/tenants/${tenantId}/snapshots/${id}/download`, { method: 'POST' }),
    snapshotDelete: (tenantId: string, id: string) =>
      request<{ ok: boolean }>(`api/tenants/${tenantId}/snapshots/${id}`, { method: 'DELETE' }),
    checkout: (tenantId: string, amountUsdCents: number) =>
      request<{ url: string; sessionId: string }>(`api/tenants/${tenantId}/billing/checkout`, {
        method: 'POST',
        body: JSON.stringify({ amountUsdCents }),
      }),
    confirm: (tenantId: string, sessionId: string) =>
      request<{ ok: boolean; balanceCents: number }>(`api/tenants/${tenantId}/billing/confirm`, {
        method: 'POST',
        body: JSON.stringify({ sessionId }),
      }),
    purchases: (tenantId: string) => request<{ items: Purchase[] }>(`api/tenants/${tenantId}/billing/purchases`),
    cancelPurchase: (tenantId: string, purchaseId: string) =>
      request<{ ok: boolean }>(`api/tenants/${tenantId}/billing/purchases/${purchaseId}/cancel`, { method: 'POST' }),
  };
}

export interface TeamPlan {
  plus: boolean;
  status: string;
  paidUntil: string | null;
  cancelAtPeriodEnd: boolean;
  configured: boolean;
}
export interface Invoice {
  id: string;
  number: string | null;
  status: string | null;
  amountCents: number;
  currency: string;
  createdAt: string;
  url: string | null;
  pdf: string | null;
}
export interface PlusLocationGrace {
  active: boolean;
  plus: boolean;
  graceUntil: string | null;
  expired: boolean;
  graceDays: number;
  servers: Array<{
    id: string;
    name: string;
    locationId: number;
    locationName: string;
    plusLocationSuspended: boolean | number;
  }>;
}
export interface ExtraResources {
  snapshots: { limit: number; used: number; plus: boolean; priceCents: number };
  allocations: { purchased: number; available: number; includedPerServer: number };
  servers: Array<{ id: string; name: string; extraAllocationSlots: number; snapshots: number }>;
}
export interface TeamSnapshot {
  id: string;
  serverId: string | null;
  serverName: string;
  name: string;
  status: string;
  sizeBytes: number;
  createdAt: string;
  completedAt: string | null;
}
