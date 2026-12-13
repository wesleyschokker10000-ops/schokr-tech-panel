import type { ApiRequest } from '../transport';
import type { PageMeta, SessionEntry } from '../types';

/** authSessions HTTP endpoints; authentication and response handling are shared by the transport. */
export function createAuthSessionsApi(request: ApiRequest) {
  return {
    list: (page = 1, pageSize = 20) =>
      request<{ items: SessionEntry[]; meta: PageMeta }>(`api/auth/sessions?page=${page}&pageSize=${pageSize}`),
    delete: (id: string) => request<{ ok: boolean }>(`api/auth/sessions/${id}`, { method: 'DELETE' }),
  };
}
