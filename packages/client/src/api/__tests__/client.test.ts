import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildUrl, createApi, parseErrorBody, type ApiError } from '../client';

describe('buildUrl', () => {
  it('joins a path onto a bare relative "/" base', () => {
    expect(buildUrl('/', 'api/user/me')).toBe('/api/user/me');
  });

  it('appends a trailing slash to a relative "/foo" base before joining', () => {
    expect(buildUrl('/foo', 'api/user/me')).toBe('/foo/api/user/me');
  });

  it('keeps an existing trailing slash on a relative base', () => {
    expect(buildUrl('/foo/', 'api/user/me')).toBe('/foo/api/user/me');
  });

  it('strips a leading slash from the path when the base is relative', () => {
    expect(buildUrl('/foo', '/api/user/me')).toBe('/foo/api/user/me');
    expect(buildUrl('/', '/api/user/me')).toBe('/api/user/me');
  });

  it('resolves against an absolute origin base', () => {
    expect(buildUrl('https://example.com', 'api/user/me')).toBe('https://example.com/api/user/me');
  });

  it('resolves against an absolute base with a trailing-slash path', () => {
    expect(buildUrl('https://example.com/base/', 'api/user/me')).toBe('https://example.com/base/api/user/me');
  });

  it('drops the last segment of an absolute base without a trailing slash (URL resolution)', () => {
    // Documents URL-resolution behavior: callers must normalize absolute bases to end
    // with '/' (useApi does this) or the final path segment is treated as a file and replaced.
    expect(buildUrl('https://example.com/base', 'api/user/me')).toBe('https://example.com/api/user/me');
  });

  it('resolves a leading-slash path from the origin root for absolute bases', () => {
    // Leading slashes are only stripped for relative bases; with absolute bases the
    // path is root-relative per standard URL resolution.
    expect(buildUrl('https://example.com/base/', '/api/user/me')).toBe('https://example.com/api/user/me');
  });
});

describe('parseErrorBody', () => {
  it('uses the json "error" field when present', async () => {
    const res = new Response(JSON.stringify({ error: 'boom' }), {
      status: 400,
      headers: { 'content-type': 'application/json' },
    });
    await expect(parseErrorBody(res)).resolves.toEqual({ status: 400, message: 'boom' });
  });

  it('falls back to the json "message" field when "error" is absent', async () => {
    const res = new Response(JSON.stringify({ message: 'not allowed' }), {
      status: 403,
      headers: { 'content-type': 'application/json' },
    });
    await expect(parseErrorBody(res)).resolves.toEqual({ status: 403, message: 'not allowed' });
  });

  it('prefers "error" over "message" when both are present', async () => {
    const res = new Response(JSON.stringify({ error: 'primary', message: 'secondary' }), {
      status: 422,
      headers: { 'content-type': 'application/json' },
    });
    await expect(parseErrorBody(res)).resolves.toEqual({ status: 422, message: 'primary' });
  });

  it('uses the raw text body for non-json responses', async () => {
    const res = new Response('upstream exploded', {
      status: 502,
      headers: { 'content-type': 'text/plain' },
    });
    await expect(parseErrorBody(res)).resolves.toEqual({ status: 502, message: 'upstream exploded' });
  });

  it('does not display an HTML gateway page as an error message', async () => {
    const res = new Response('<!DOCTYPE html><html><head><title>502 Bad gateway</title></head></html>', {
      status: 502,
      headers: { 'content-type': 'text/html' },
    });
    await expect(parseErrorBody(res)).resolves.toEqual({
      status: 502,
      message: 'The service is temporarily unavailable. Please try again in a moment.',
    });
  });

  it('falls back to statusText when the json body has no usable fields', async () => {
    const res = new Response(JSON.stringify({}), {
      status: 500,
      statusText: 'Internal Server Error',
      headers: { 'content-type': 'application/json' },
    });
    await expect(parseErrorBody(res)).resolves.toEqual({ status: 500, message: 'Internal Server Error' });
  });

  it('falls back to statusText when the json body is malformed', async () => {
    const res = new Response('{not json', {
      status: 500,
      statusText: 'Internal Server Error',
      headers: { 'content-type': 'application/json' },
    });
    await expect(parseErrorBody(res)).resolves.toEqual({ status: 500, message: 'Internal Server Error' });
  });

  it('falls back to statusText when a non-json body is empty', async () => {
    const res = new Response('', { status: 404, statusText: 'Not Found' });
    await expect(parseErrorBody(res)).resolves.toEqual({ status: 404, message: 'Not Found' });
  });
});

describe('createApi request', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function stubFetch(res: Response) {
    const fetchMock = vi.fn<(input: string | URL | Request, init?: RequestInit) => Promise<Response>>(async () => res);
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  function jsonResponse(body: unknown, status = 200, statusText = ''): Response {
    return new Response(JSON.stringify(body), {
      status,
      statusText,
      headers: { 'content-type': 'application/json' },
    });
  }

  it('attaches the bearer auth header when a token is present', async () => {
    const fetchMock = stubFetch(jsonResponse({ user: null }));
    const api = createApi('/', () => 'tok-123');

    await api.auth.me();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/user/me');
    expect(init?.headers).toMatchObject({
      'content-type': 'application/json',
      authorization: 'Bearer tok-123',
    });
  });

  it('omits the auth header when no token is available', async () => {
    const fetchMock = stubFetch(jsonResponse({ user: null }));
    const api = createApi('/', () => null);

    await api.auth.me();

    const [, init] = fetchMock.mock.calls[0];
    expect(init?.headers).not.toHaveProperty('authorization');
  });

  it('throws a parsed ApiError when the response is not ok', async () => {
    stubFetch(jsonResponse({ error: 'invalid credentials' }, 401));
    const api = createApi('/', () => null);

    const err = await api.auth
      .login({ identifier: 'a', password: 'b' })
      .then(() => null)
      .catch((e: unknown) => e as ApiError);

    expect(err).toMatchObject({ status: 401, message: 'invalid credentials' });
  });

  it('resolves to undefined for a 204 response', async () => {
    stubFetch(new Response(null, { status: 204 }));
    const api = createApi('/', () => 'tok-123');

    await expect(api.authSessions.delete('sess-1')).resolves.toBeUndefined();
  });

  it('throws an ApiError for an ok non-json response', async () => {
    stubFetch(new Response('<html>oops</html>', { status: 200, headers: { 'content-type': 'text/html' } }));
    const api = createApi('/', () => null);

    const err = await api.auth
      .me()
      .then(() => null)
      .catch((e: unknown) => e as ApiError);

    expect(err).toMatchObject({
      status: 200,
      message: 'Unexpected response format (expected JSON). <html>oops</html>',
    });
  });
});
