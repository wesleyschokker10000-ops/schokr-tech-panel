import type { ApiRequest } from '../transport';
import type { AccessInfo, AuditEntry, PageMeta, Tenant, TenantMember, TenantResources, TenantRole } from '../types';

/** tenants HTTP endpoints; authentication and response handling are shared by the transport. */
export function createTenantsApi(request: ApiRequest) {
  return {
    list: () => request<{ items: Tenant[] }>('api/tenants'),
    create: (data: { name: string }) =>
      request<{ id: string; name: string }>('api/tenants', { method: 'POST', body: JSON.stringify(data) }),
    access: (tenantId: string) => request<AccessInfo>(`api/tenants/${tenantId}/access`),
    members: (tenantId: string) => request<{ items: TenantMember[] }>(`api/tenants/${tenantId}/members`),
    assignMemberRole: (tenantId: string, userId: string, role: string) =>
      request<{ ok: boolean; role: string; roleName: string; customRoleId: string | null }>(
        `api/tenants/${tenantId}/members/${userId}/role`,
        { method: 'PATCH', body: JSON.stringify({ role }) },
      ),
    roles: {
      list: (tenantId: string) => request<{ items: TenantRole[] }>(`api/tenants/${tenantId}/roles`),
      create: (
        tenantId: string,
        body: {
          name: string;
          description?: string;
          permissions: string[];
          serverIds?: string[];
          dashboardSections?: string[];
        },
      ) => request<TenantRole>(`api/tenants/${tenantId}/roles`, { method: 'POST', body: JSON.stringify(body) }),
      update: (
        tenantId: string,
        roleId: string,
        body: {
          name?: string;
          description?: string | null;
          permissions?: string[];
          serverIds?: string[];
          dashboardSections?: string[];
        },
      ) =>
        request<TenantRole>(`api/tenants/${tenantId}/roles/${roleId}`, {
          method: 'PATCH',
          body: JSON.stringify(body),
        }),
      delete: (tenantId: string, roleId: string) =>
        request<{ ok: boolean }>(`api/tenants/${tenantId}/roles/${roleId}`, { method: 'DELETE' }),
    },
    audit: (tenantId: string, page = 1, pageSize = 10) =>
      request<{ items: AuditEntry[]; meta: PageMeta }>(
        `api/tenants/${tenantId}/audit?page=${page}&pageSize=${pageSize}`,
      ),
    addMemberByEmail: (tenantId: string, email: string, role?: string) =>
      request<{ ok: boolean }>(`api/tenants/${tenantId}/members/by-email`, {
        method: 'POST',
        body: JSON.stringify({ email, role }),
      }),
    removeMember: (tenantId: string, userId: string) =>
      request<{ ok: boolean }>(`api/tenants/${tenantId}/members/${userId}`, { method: 'DELETE' }),
    transfer: (tenantId: string, userId: string) =>
      request<{ ok: boolean }>(`api/tenants/${tenantId}/transfer`, {
        method: 'POST',
        body: JSON.stringify({ userId }),
      }),
    passwordGet: (tenantId: string) => request<{ password: string }>(`api/tenants/${tenantId}/password`),
    passwordRotate: (tenantId: string) =>
      request<{ password: string }>(`api/tenants/${tenantId}/password/rotate`, { method: 'POST' }),
    resources: (tenantId: string) => request<TenantResources>(`api/tenants/${tenantId}/resources`),
    delete: (tenantId: string) => request<{ ok: boolean }>(`api/tenants/${tenantId}`, { method: 'DELETE' }),
  };
}
