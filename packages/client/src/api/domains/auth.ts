import type { ApiRequest } from '../transport';
import type { PublicProfile, UserProfile, UserSearchHit } from '../types';

/** auth HTTP endpoints; authentication and response handling are shared by the transport. */
export function createAuthApi(request: ApiRequest) {
  return {
    register: (data: { email: string; username: string; password: string; referralCode?: string; capToken?: string }) =>
      request<{ token: string; userId: string }>('api/auth/register', { method: 'POST', body: JSON.stringify(data) }),
    login: (data: { identifier: string; password: string; capToken?: string }) =>
      request<{ token: string; userId: string }>('api/auth/login', { method: 'POST', body: JSON.stringify(data) }),
    logout: () => request<{ ok: boolean }>('api/auth/logout', { method: 'POST' }),
    me: (tokenOverride?: string) =>
      request<{ user: UserProfile | null }>('api/user/me', {
        method: 'GET',
        headers: tokenOverride ? { authorization: `Bearer ${tokenOverride}` } : undefined,
      }),
    searchUsers: (q: string) => request<{ items: UserSearchHit[] }>(`api/user/search?q=${encodeURIComponent(q)}`),
    profile: (tag: string) => request<PublicProfile>(`api/user/profile?tag=${encodeURIComponent(tag)}`),
    discordLink: (redirect?: string) =>
      request<{ url: string }>(`api/auth/discord/link${redirect ? `?redirect=${encodeURIComponent(redirect)}` : ''}`, {
        method: 'GET',
      }),
  };
}
