import type { ApiRequest } from '../transport';
import type { PageMeta, WalletPocket, WalletTransaction } from '../types';

/** wallet HTTP endpoints; authentication and response handling are shared by the transport. */
export function createWalletApi(request: ApiRequest) {
  return {
    get: (tenantId: string) =>
      request<{ balanceCents: number; paymentsEnabled: boolean; handle: string | null }>(
        `api/tenants/${tenantId}/wallet`,
      ),
    transactions: (tenantId: string, page = 1, pageSize = 20, withUser?: string) =>
      request<{ items: WalletTransaction[]; meta: PageMeta }>(
        `api/tenants/${tenantId}/wallet/transactions?page=${page}&pageSize=${pageSize}${withUser ? `&with=${encodeURIComponent(withUser)}` : ''}`,
      ),
    transfer: (tenantId: string, body: { to: string; amountCents: number }, idempotencyKey?: string) =>
      request<{ ok: boolean; balanceCents: number }>(`api/tenants/${tenantId}/wallet/transfer`, {
        method: 'POST',
        headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
        body: JSON.stringify(body),
      }),
    updateSettings: (tenantId: string, body: { paymentsEnabled?: boolean; handle?: string | null }) =>
      request<{ ok: boolean; paymentsEnabled: boolean; handle: string | null }>(
        `api/tenants/${tenantId}/wallet/settings`,
        { method: 'PATCH', body: JSON.stringify(body) },
      ),
    pockets: {
      list: (tenantId: string) => request<{ items: WalletPocket[] }>(`api/tenants/${tenantId}/wallet/pockets`),
      create: (
        tenantId: string,
        body: { name: string; color?: string; icon?: string; type?: string; stakingDurationDays?: number },
      ) =>
        request<WalletPocket>(`api/tenants/${tenantId}/wallet/pockets`, {
          method: 'POST',
          body: JSON.stringify(body),
        }),
      update: (tenantId: string, pocketId: string, body: { name?: string; color?: string; icon?: string }) =>
        request<WalletPocket>(`api/tenants/${tenantId}/wallet/pockets/${pocketId}`, {
          method: 'PATCH',
          body: JSON.stringify(body),
        }),
      delete: (tenantId: string, pocketId: string) =>
        request<{ ok: boolean }>(`api/tenants/${tenantId}/wallet/pockets/${pocketId}`, { method: 'DELETE' }),
      transfer: (
        tenantId: string,
        pocketId: string,
        body: { amountCents: number; direction: 'to_pocket' | 'from_pocket' | 'to_pocket_id'; toPocketId?: string },
        idempotencyKey?: string,
      ) =>
        request<{
          ok: boolean;
          walletBalanceCents?: number;
          pocketBalanceCents?: number;
          fromPocketBalanceCents?: number;
          toPocketBalanceCents?: number;
        }>(`api/tenants/${tenantId}/wallet/pockets/${pocketId}/transfer`, {
          method: 'POST',
          headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
          body: JSON.stringify(body),
        }),
      distributeInterest: (tenantId: string) =>
        request<{
          ok: boolean;
          distributed: number;
          updates: Array<{ pocketId: string; pocketName: string; interest: number; days: number }>;
        }>(`api/tenants/${tenantId}/wallet/pockets/distribute-interest`, { method: 'POST' }),
    },
  };
}
