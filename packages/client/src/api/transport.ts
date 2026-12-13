export interface ApiError {
  status: number;
  message: string;
}

export class ApiRequestError extends Error implements ApiError {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export function buildUrl(baseUrl: string, path: string) {
  if (baseUrl.startsWith('/')) {
    const normalized = baseUrl.endsWith('/') ? baseUrl : baseUrl + '/';
    return normalized + path.replace(/^\//, '');
  }
  return new URL(path, baseUrl).toString();
}

export async function parseErrorBody(res: Response): Promise<ApiError> {
  const contentType = res.headers.get('content-type')?.toLowerCase() || '';
  const isJson = contentType.includes('application/json');
  const body: unknown = isJson ? await res.json().catch(() => ({})) : { error: await res.text().catch(() => '') };
  const record = (typeof body === 'object' && body !== null ? body : {}) as { error?: unknown; message?: unknown };
  const rawMessage = String(record.error || record.message || res.statusText || 'Request failed');
  const isHtml = contentType.includes('text/html') || /<(?:!doctype|html|head|body)\b/i.test(rawMessage);
  const message = isHtml
    ? 'The service is temporarily unavailable. Please try again in a moment.'
    : rawMessage.slice(0, 500);
  return { status: res.status, message };
}

export type ApiRequest = <T>(path: string, init?: RequestInit) => Promise<T>;

/** Build one typed transport for every feature API. */
export function createTransport(baseUrl: string, getToken: () => string | null): ApiRequest {
  async function request<T>(path: string, init?: RequestInit): Promise<T> {
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    const token = getToken();
    if (token) headers['authorization'] = `Bearer ${token}`;
    if (init?.method && init.method !== 'GET' && init.method !== 'HEAD')
      headers['Idempotency-Key'] = crypto.randomUUID();
    const url = buildUrl(baseUrl, path);
    const res = await fetch(url, {
      ...init,
      headers: { ...headers, ...(init?.headers as Record<string, string> | undefined) },
    });
    if (
      typeof window !== 'undefined' &&
      /api\/tenants\/[^/]+\/servers\/[^/]+\//.test(path) &&
      !path.endsWith('/lifecycle') &&
      (res.status === 409 ||
        res.status >= 500 ||
        (res.ok && /\/settings\/(?:transfer(?:\/cancel)?|reinstall)$/.test(path)))
    ) {
      window.dispatchEvent(new CustomEvent('server-lifecycle-change', { detail: { path } }));
    }
    const isJson = res.headers.get('content-type')?.includes('application/json');
    if (!res.ok) {
      const failure = await parseErrorBody(res);
      throw new ApiRequestError(failure.status, failure.message);
    }
    if (res.status === 204) return undefined as T;
    if (!isJson) {
      const text = await res.text().catch(() => '');
      const snippet = text.slice(0, 120).replace(/\s+/g, ' ').trim();
      throw new ApiRequestError(res.status, `Unexpected response format (expected JSON). ${snippet}`);
    }
    return res.json() as Promise<T>;
  }
  return request;
}
