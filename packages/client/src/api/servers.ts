/**
 * Server Control API
 * REST endpoints for server commands and control (mounted at /api/core/control)
 */
import { useMemo } from 'react';
import { useApp } from '@/providers/AppProvider';
import { ApiRequestError, buildUrl, parseErrorBody } from './transport';

function getAuthToken(): string | null {
  try {
    return localStorage.getItem('manhattan_token');
  } catch {
    return null;
  }
}

export function createServersApi(baseUrl: string, getToken: () => string | null) {
  async function post(
    path: string,
    failureMessage: string,
    body?: unknown,
    key: string = crypto.randomUUID(),
  ): Promise<void> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json', 'Idempotency-Key': key };
    const token = getToken();
    if (token) headers['Authorization'] = `Bearer ${token}`;
    const response = await fetch(buildUrl(baseUrl, path), {
      method: 'POST',
      headers,
      credentials: 'include',
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!response.ok) {
      const { message } = await parseErrorBody(response);
      throw new ApiRequestError(response.status, message || `${failureMessage}: ${response.status}`);
    }
  }

  return {
    sendServerCommand: (serverId: string, tenantId: string, command: string, key?: string) =>
      post(`api/core/control/servers/${serverId}/command`, 'Failed to send command', { tenantId, command }, key),
    sendServerPower: (
      serverId: string,
      tenantId: string,
      signal: 'start' | 'stop' | 'restart' | 'kill',
      key?: string,
    ) => post(`api/core/control/servers/${serverId}/power`, 'Failed to send power signal', { tenantId, signal }, key),
  };
}

export type ServersApi = ReturnType<typeof createServersApi>;

export function useServersApi(): ServersApi {
  const { config } = useApp();
  const base = config.apiBaseUrl;
  const normalized = base.endsWith('/') ? base : base + '/';
  return useMemo(() => createServersApi(normalized, getAuthToken), [normalized]);
}
