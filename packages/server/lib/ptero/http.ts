import type { ServerConfig } from '../../../types/index';

function panelErrorDetail(body: string): string | undefined {
  try {
    const detail = (JSON.parse(body) as { errors?: Array<{ detail?: unknown }> }).errors?.[0]?.detail;
    return typeof detail === 'string' && !/<(?:!doctype|html|body)\b/i.test(detail) ? detail.slice(0, 300) : undefined;
  } catch {
    return undefined;
  }
}

export class PteroHttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly detail?: string,
  ) {
    super(message);
    this.name = 'PteroHttpError';
  }
}

export function createPteroHttp(cfg: ServerConfig) {
  const base = cfg.pterodactyl?.url?.replace(/\/$/, '') || '';
  const apiKey = cfg.pterodactyl?.apiKey || '';
  const clientKey = cfg.pterodactyl?.clientKey || '';
  const headers = {
    'Content-Type': 'application/json',
    Accept: 'application/vnd.pterodactyl.v1+json',
    Authorization: `Bearer ${apiKey}`,
  };
  const clientHeaders = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    Authorization: `Bearer ${clientKey}`,
  };

  async function appGet<T = unknown>(path: string): Promise<T> {
    const url = `${base}/api/application${path}`;
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`Ptero GET ${path} failed: ${res.status}`);
    return res.json() as Promise<T>;
  }
  async function appPost<T = unknown>(path: string, body: unknown): Promise<T> {
    const url = `${base}/api/application${path}`;
    console.log('[Ptero] POST', path);
    const res = await fetch(url, {
      method: 'POST',
      headers,
      signal: AbortSignal.timeout(30_000),
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Ptero POST ${path} failed: ${res.status} - ${text}`);
    }
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      const text = await res.text();
      throw new Error(`Ptero POST ${path} returned non-JSON response: ${text}`);
    }
    return res.json() as Promise<T>;
  }
  async function appPatch(path: string, body: unknown): Promise<unknown> {
    const url = `${base}/api/application${path}`;
    const res = await fetch(url, {
      method: 'PATCH',
      headers,
      signal: AbortSignal.timeout(30_000),
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new PteroHttpError(
        res.status,
        `Ptero PATCH ${path} failed: ${res.status}${text ? ` - ${text}` : ''}`,
        panelErrorDetail(text),
      );
    }
    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      return res.json();
    }
    return {};
  }
  async function appDelete(path: string) {
    const res = await fetch(`${base}/api/application${path}`, {
      method: 'DELETE',
      headers,
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new PteroHttpError(res.status, `Ptero DELETE ${path} failed: ${res.status}`);
  }

  async function clientGet<T = unknown>(path: string): Promise<T> {
    const res = await fetch(`${base}/api/client${path}`, {
      headers: clientHeaders,
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new PteroHttpError(
        res.status,
        `Ptero Client GET ${path} failed: ${res.status}${text ? ` - ${text}` : ''}`,
        panelErrorDetail(text),
      );
    }
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      const text = await res.text();
      throw new Error(`Ptero Client GET ${path} returned non-JSON response: ${text}`);
    }
    return res.json() as Promise<T>;
  }

  async function clientGetText(path: string): Promise<string> {
    const res = await fetch(`${base}/api/client${path}`, {
      headers: clientHeaders,
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`Ptero Client GET ${path} failed: ${res.status}${text ? ` - ${text}` : ''}`);
    }
    return res.text();
  }

  async function clientPost<T = unknown>(path: string, body: unknown): Promise<T | null> {
    const res = await fetch(`${base}/api/client${path}`, {
      method: 'POST',
      headers: clientHeaders,
      signal: AbortSignal.timeout(30_000),
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new PteroHttpError(
        res.status,
        `Ptero Client POST ${path} failed: ${res.status}${text ? ` - ${text}` : ''}`,
        panelErrorDetail(text),
      );
    }
    if (res.status === 204) {
      return null;
    }
    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      return res.json() as Promise<T>;
    }
    return null;
  }

  async function clientPut(path: string, body: unknown): Promise<unknown> {
    const res = await fetch(`${base}/api/client${path}`, {
      method: 'PUT',
      headers: clientHeaders,
      signal: AbortSignal.timeout(30_000),
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`Ptero Client PUT ${path} failed: ${res.status}`);
    return res.json().catch(() => ({}));
  }

  async function clientPostRaw(path: string, body: string, contentType = 'text/plain') {
    const res = await fetch(`${base}/api/client${path}`, {
      method: 'POST',
      headers: { ...clientHeaders, 'Content-Type': contentType },
      signal: AbortSignal.timeout(30_000),
      body,
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`Ptero Client POST ${path} failed: ${res.status}${text ? ` - ${text}` : ''}`);
    }
    return null;
  }

  async function clientDelete(path: string, body?: unknown): Promise<null> {
    const res = await fetch(`${base}/api/client${path}`, {
      method: 'DELETE',
      headers: clientHeaders,
      signal: AbortSignal.timeout(30_000),
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`Ptero Client DELETE ${path} failed: ${res.status}${text ? ` - ${text}` : ''}`);
    }
    return null;
  }

  return {
    appGet,
    appPost,
    appPatch,
    appDelete,
    clientGet,
    clientGetText,
    clientPost,
    clientPut,
    clientPostRaw,
    clientDelete,
  };
}

export type PteroHttp = ReturnType<typeof createPteroHttp>;
