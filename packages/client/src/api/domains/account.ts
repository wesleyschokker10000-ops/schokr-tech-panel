import type { ApiRequest } from '../transport';
import type { AuditEntry, PageMeta } from '../types';

/** account HTTP endpoints; authentication and response handling are shared by the transport. */
export function createAccountApi(request: ApiRequest) {
  return {
    update: (data: {
      email?: string;
      username?: string;
      bio?: string | null;
      isPrivate?: boolean;
      avatarUrl?: string | null;
      bannerUrl?: string | null;
    }) => request<{ ok: boolean }>('api/auth/account', { method: 'PATCH', body: JSON.stringify(data) }),
    changePassword: (data: { currentPassword: string; newPassword: string }) =>
      request<{ ok: boolean }>('api/auth/account/password', { method: 'POST', body: JSON.stringify(data) }),
    delete: () => request<{ ok: boolean }>('api/auth/account/delete', { method: 'DELETE' }),
    audit: (page = 1, pageSize = 20) =>
      request<{ items: AuditEntry[]; meta: PageMeta }>('api/auth/audit?page=' + page + '&pageSize=' + pageSize),
    unlink: (provider: 'discord' | 'google') =>
      request<{ ok: boolean }>('api/auth/account/unlink', { method: 'POST', body: JSON.stringify({ provider }) }),
    convert: (data: { email: string; username: string; password: string }) =>
      request<{ ok: boolean }>('api/auth/account/convert', { method: 'POST', body: JSON.stringify(data) }),
  };
}
