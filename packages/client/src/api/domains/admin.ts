import type { AdminHalloweenOverview, AdminHalloweenDetail } from '@heliactyl/types/admin-halloween';
import { createAdminOperationsApi } from './adminOperations';
import type { ApiRequest } from '../transport';
export interface AdminUser {
  id: string;
  username: string | null;
  email: string | null;
  avatarUrl: string | null;
  createdAt: string;
  banned: boolean | number;
  bannedReason?: string;
  economyLocked: boolean | number;
  isAdmin: boolean | number;
  maxTenants?: number | null;
  teams: number;
  servers: number;
  creditsCents: number;
}
export interface AdminSecurity {
  identity: { id: string; discordId: string | null; hasPassword: boolean; googleLinked: boolean };
  sessions: Array<{ id: string; createdAt: string; expiresAt: string; ip: string | null; userAgent: string | null }>;
  totalSessions: number;
  notes: Array<{ id: string; body: string; createdAt: string; author: string | null }>;
}
export interface AdminTeam {
  id: string;
  name: string;
  creditsCents: number;
  packageId: string;
  extraMemoryMb: number;
  extraDiskMb: number;
  extraCpuPercent: number;
  extraServerSlots: number;
  servers: number;
  base: { memoryMb: number; diskMb: number; cpuPercent: number; serverSlots: number } | null;
}
export interface AdminServer {
  id: string;
  name: string;
  pteroIdentifier: string;
  tenantId: string;
  memoryMb: number;
  diskMb: number;
  cpuPercent: number;
  locationId: number;
  teamName: string;
  owner: string;
  ownerId: string;
  status: string;
  createdAt: string;
}
export interface AdminUserDetail {
  user: AdminUser;
  teams: AdminTeam[];
  servers: AdminServer[];
}
export interface AdminOverview {
  users: { total: number; suspended: number; locked: number };
  teams: { total: number };
  servers: { total: number; memoryMb: number; diskMb: number; cpuPercent: number };
  wallet: { creditsCents: number };
  revenue: { usdCents: number };
  recent: AdminUser[];
  updatedAt: string;
}
export interface AdminPoint {
  day: string;
  users: number;
  servers: number;
  earnedCents: number;
  spentCents: number;
  revenueCents: number;
}
export interface AdminActivity {
  id: string;
  action: string;
  actor: string | null;
  tenantId: string | null;
  createdAt: string;
  metadata: Record<string, unknown> | null;
}
export interface AdminNode {
  id: number;
  name: string;
  fqdn: string;
  memory: number;
  disk: number;
  maintenanceMode: boolean;
  available: boolean;
  stats: Record<string, unknown> | null;
}
export interface AdminList<T> {
  items: T[];
  total: number;
  page: number;
}
export function createAdminApi(request: ApiRequest) {
  function post<T>(path: string, body: unknown, key?: string) {
    return request<T>(`api/admin/${path}`, {
      method: 'POST',
      body: JSON.stringify(body),
      ...(key ? { headers: { 'Idempotency-Key': key } } : {}),
    });
  }
  return {
    ...createAdminOperationsApi(request),
    halloween: (page = 1, q = '', filter = 'all') =>
      request<AdminHalloweenOverview>(
        `api/admin/halloween?page=${page}&q=${encodeURIComponent(q)}&filter=${encodeURIComponent(filter)}`,
      ),
    completeHalloween: (id: string, body: { hunt: 'main' | 'bonus' | 'both'; awardCredits: boolean; reason: string }) =>
      post<{ ok: boolean; awardedCents: number }>(`halloween/players/${encodeURIComponent(id)}/complete`, body),
    halloweenPlayer: (id: string) =>
      request<AdminHalloweenDetail>(`api/admin/halloween/players/${encodeURIComponent(id)}`),
    access: () => request<{ allowed: boolean }>('api/admin/access'),
    overview: () => request<AdminOverview>('api/admin/overview'),
    analytics: (days: number) =>
      request<{ points: AdminPoint[]; days: number; note: string }>(`api/admin/analytics?days=${days}`),
    users: (page = 1, q = '') =>
      request<AdminList<AdminUser>>(`api/admin/directory/users?page=${page}&q=${encodeURIComponent(q)}`),
    user: (id: string) => request<AdminUserDetail>(`api/admin/directory/users/${encodeURIComponent(id)}`),
    userSecurity: (id: string) =>
      request<AdminSecurity>(`api/admin/directory/users/${encodeURIComponent(id)}/security`),
    resetPassword: (
      id: string,
      body: { password: string; confirmation: string; currentPassword: string; reason: string },
    ) => post(`directory/users/${encodeURIComponent(id)}/password`, body),
    revokeUserSessions: (id: string, reason: string, sessionId?: string) =>
      post(`directory/users/${encodeURIComponent(id)}/sessions/revoke`, { reason, sessionId }),
    addUserNote: (id: string, body: string) => post(`directory/users/${encodeURIComponent(id)}/notes`, { body }),
    servers: (page = 1, q = '') =>
      request<AdminList<AdminServer> & { panelAvailable: boolean }>(
        `api/admin/directory/servers?page=${page}&q=${encodeURIComponent(q)}`,
      ),
    activity: (page = 1) => request<AdminList<AdminActivity>>(`api/admin/activity?page=${page}`),
    locationAccess: () =>
      request<{ items: Array<{ id: number; name: string; slug: string; plusOnly: boolean }> }>(
        'api/admin/location-access',
      ),
    setLocationAccess: (id: number, plusOnly: boolean) =>
      request<{ ok: boolean }>(`api/admin/location-access/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ plusOnly }),
      }),
    nodes: () => request<{ items: AdminNode[] }>('api/admin/infrastructure'),
    credits: (
      id: string,
      body: { action: 'add' | 'remove' | 'set'; amountCents: number; reason: string },
      key: string,
    ) => post(`directory/teams/${id}/credits`, body, key),
    resources: (
      id: string,
      body: {
        extraMemoryMb: number;
        extraDiskMb: number;
        extraCpuPercent: number;
        extraServerSlots: number;
        reason: string;
      },
    ) => post(`directory/teams/${id}/resources`, body),
    unlock: (id: string, reason: string) => post(`users/${id}/economy/unlock`, { reason }),
    userSuspension: (id: string, suspended: boolean, reason: string) =>
      post(`directory/users/${id}/suspension`, { suspended, reason }),
    serverSuspension: (id: string, suspended: boolean, reason: string) =>
      post(`directory/servers/${id}/suspension`, { suspended, reason }),
    serverResources: (id: string, body: { memoryMb: number; diskMb: number; cpuPercent: number; reason: string }) =>
      post(`directory/servers/${id}/resources`, body),
  };
}
