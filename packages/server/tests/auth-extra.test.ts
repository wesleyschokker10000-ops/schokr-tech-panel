/**
 * Auth edge paths: duplicate registration, wrong-password login, enforced
 * rate limits, password change flow, garbage tokens, and logout revocation.
 *
 * Hermetic: a fake Pterodactyl panel is served on a loopback port so user
 * registration (which provisions a tenant panel account) never reaches the
 * live panel from config.yml.
 *
 * Note on rate limits: makeTestConfig spreads caller overrides BEFORE it
 * re-sets `security` (forcing disableRateLimits: true), so a `security`
 * override passed to makeTestApp is silently clobbered. To exercise enforced
 * rate limiting we build the config with makeTestConfig, replace `security`
 * on the result, and call createApp directly.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { createApp } from '../index';
import { makeTestApp, makeTestConfig } from './helpers';

// ---------------------------------------------------------------------------
// Fake Pterodactyl panel
// ---------------------------------------------------------------------------

let panel: ReturnType<typeof Bun.serve>;
let panelUrl = '';
let nextPteroUserId = 1;

function startFakePanel(): void {
  panel = Bun.serve({
    port: 0,
    fetch(req: Request): Response {
      const { pathname } = new URL(req.url);
      if (req.method === 'POST' && pathname === '/api/application/users') {
        return Response.json({ object: 'user', attributes: { id: nextPteroUserId++ } }, { status: 201 });
      }
      if (req.method === 'DELETE' && /^\/api\/application\/users\/\d+$/.test(pathname)) {
        return new Response(null, { status: 204 });
      }
      // Startup jobs (egg sync, server reconcile) probe these; empty sets.
      if (req.method === 'GET' && pathname === '/api/application/nests') {
        return Response.json({ data: [] });
      }
      if (req.method === 'GET' && pathname === '/api/application/servers') {
        return Response.json({ data: [] });
      }
      return Response.json({ error: 'Unhandled fake panel path', path: pathname }, { status: 404 });
    },
  });
  panelUrl = `http://127.0.0.1:${panel.port}`;
}

// ---------------------------------------------------------------------------
// App fixtures: one app with rate limits disabled (helpers default), one with
// rate limits enforced.
// ---------------------------------------------------------------------------

type TestApp = Awaited<ReturnType<typeof makeTestApp>>['app'];

let appOpen: TestApp; // rate limits disabled
let appLimited: TestApp; // rate limits ENFORCED
let stopLimitedJobs: (() => void) | null = null;

beforeAll(async () => {
  startFakePanel();
  const pterodactyl = { url: panelUrl, apiKey: 'test-app-key', clientKey: 'test-client-key' };

  ({ app: appOpen } = await makeTestApp({ pterodactyl }));

  const cfg = await makeTestConfig({ pterodactyl });
  const limited = await createApp({
    config: {
      ...cfg,
      server: { ...cfg.server, trustProxyHeaders: true },
      security: { ...cfg.security, disableRateLimits: false },
      // Distinct namespace: a same-millisecond makeTestConfig call would
      // otherwise share rate-limit buckets with appOpen.
      redis: { ...cfg.redis, namespace: `${cfg.redis.namespace ?? 'heliactyl:test'}-rl` },
    },
    serve: false,
  });
  limited.jobs.stop();
  stopLimitedJobs = () => limited.jobs.stop();
  appLimited = limited.app;
});

afterAll(() => {
  stopLimitedJobs?.();
  panel.stop(true);
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

interface AuthBody {
  token?: string;
  userId?: string;
  error?: string;
}

interface MeBody {
  user: { id: string; email: string | null; username: string | null; hasPassword?: boolean } | null;
  error?: string;
}

interface OkBody {
  ok?: boolean;
  error?: string;
}

let credSeq = 0;
function uniqueCreds(): { email: string; username: string; password: string } {
  const tag = `${Date.now().toString(36)}${(credSeq++).toString(36)}`;
  return { email: `ax_${tag}@test.dev`, username: `ax_${tag}`, password: 'P@ssw0rd123' };
}

let ipSeq = 0;
function uniqueIp(): string {
  const n = ipSeq++;
  return `10.99.${Math.floor(n / 250)}.${(n % 250) + 1}`;
}

function postJson(app: TestApp, path: string, body: unknown, headers: Record<string, string> = {}): Promise<Response> {
  return Promise.resolve(
    app.request(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    }),
  );
}

async function register(
  app: TestApp,
  headers: Record<string, string> = {},
): Promise<{
  token: string;
  email: string;
  username: string;
  password: string;
}> {
  const creds = uniqueCreds();
  const res = await postJson(app, '/auth/register', creds, headers);
  expect(res.status).toBe(201);
  const json = (await res.json()) as AuthBody;
  expect(json.token).toBeTruthy();
  return { token: json.token as string, ...creds };
}

/**
 * The limiter buckets by wall-clock window (floor(now / windowSeconds)). If a
 * window boundary falls in the middle of a burst the counts split across two
 * buckets and no 429 fires. Detect that (rare) case and rerun the burst from a
 * fresh IP, which then has the whole new window to itself.
 */
async function runInStableWindow<T>(windowSeconds: number, burst: (ip: string) => Promise<T>): Promise<T> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const before = Math.floor(Date.now() / 1000 / windowSeconds);
    const result = await burst(uniqueIp());
    const after = Math.floor(Date.now() / 1000 / windowSeconds);
    if (before === after) return result;
  }
  throw new Error('rate-limit window kept rolling over across retries');
}

// ---------------------------------------------------------------------------
// Registration duplicates
// ---------------------------------------------------------------------------

describe('Auth registration duplicates', () => {
  test('re-registering an existing email is rejected with 409', async () => {
    const first = await register(appOpen);
    const res = await postJson(appOpen, '/auth/register', {
      email: first.email,
      username: uniqueCreds().username,
      password: 'AnotherP@ss1',
    });
    expect(res.status).toBe(409);
    const json = (await res.json()) as AuthBody;
    expect(json.error).toBe('Email or username already in use');
    expect(json.token).toBeUndefined();
  });

  test('re-registering an existing username is rejected with 409', async () => {
    const first = await register(appOpen);
    const res = await postJson(appOpen, '/auth/register', {
      email: uniqueCreds().email,
      username: first.username,
      password: 'AnotherP@ss1',
    });
    expect(res.status).toBe(409);
    const json = (await res.json()) as AuthBody;
    expect(json.error).toBe('Email or username already in use');
  });
});

// ---------------------------------------------------------------------------
// Login failures
// ---------------------------------------------------------------------------

describe('Auth login failures', () => {
  test('wrong password returns 401 Invalid credentials and no token', async () => {
    const user = await register(appOpen);
    const res = await postJson(appOpen, '/auth/login', {
      identifier: user.email,
      password: 'WrongPassword1',
    });
    expect(res.status).toBe(401);
    const json = (await res.json()) as AuthBody;
    expect(json.error).toBe('Invalid credentials');
    expect(json.token).toBeUndefined();

    // Sanity: the right password still works.
    const ok = await postJson(appOpen, '/auth/login', {
      identifier: user.email,
      password: user.password,
    });
    expect(ok.status).toBe(200);
    const okJson = (await ok.json()) as AuthBody;
    expect(okJson.token).toBeTruthy();
  });

  test('unknown identifier returns the same 401 as a bad password', async () => {
    const res = await postJson(appOpen, '/auth/login', {
      identifier: 'nobody-here@test.dev',
      password: 'WhateverP@ss1',
    });
    expect(res.status).toBe(401);
    const json = (await res.json()) as AuthBody;
    expect(json.error).toBe('Invalid credentials');
  });
});

// ---------------------------------------------------------------------------
// Rate limiting (enforced app)
// ---------------------------------------------------------------------------

describe('Auth rate limiting (enforced)', () => {
  test('register: 6th attempt from the same IP within the window is 429', async () => {
    const statuses = await runInStableWindow(3600, async (ip) => {
      const out: number[] = [];
      for (let i = 0; i < 6; i++) {
        const res = await postJson(appLimited, '/auth/register', uniqueCreds(), { 'x-forwarded-for': ip });
        out.push(res.status);
        if (res.status === 429) {
          const json = (await res.json()) as AuthBody;
          expect(json.error).toContain('Too many registration attempts');
        } else {
          await res.json();
        }
      }
      return out;
    });
    expect(statuses.slice(0, 5)).toEqual([201, 201, 201, 201, 201]);
    expect(statuses[5]).toBe(429);
  });

  test('login: 11th wrong-password attempt from the same IP within a minute is 429', async () => {
    // Register from its own IP so the register limiter is untouched by it.
    const user = await register(appLimited, { 'x-forwarded-for': uniqueIp() });

    const statuses = await runInStableWindow(60, async (ip) => {
      const out: number[] = [];
      for (let i = 0; i < 11; i++) {
        const res = await postJson(
          appLimited,
          '/auth/login',
          { identifier: user.email, password: 'WrongPassword1' },
          { 'x-forwarded-for': ip },
        );
        out.push(res.status);
        if (res.status === 429) {
          const json = (await res.json()) as AuthBody;
          expect(json.error).toContain('Too many login attempts');
        } else {
          await res.json();
        }
      }
      return out;
    });
    expect(statuses.slice(0, 10)).toEqual(Array(10).fill(401));
    expect(statuses[10]).toBe(429);

    // The limit is keyed per-IP: a fresh IP can still log in.
    const ok = await postJson(
      appLimited,
      '/auth/login',
      { identifier: user.email, password: user.password },
      { 'x-forwarded-for': uniqueIp() },
    );
    expect(ok.status).toBe(200);
  });
});

// ---------------------------------------------------------------------------
// Password change
// ---------------------------------------------------------------------------

describe('Auth password change', () => {
  test('wrong current password is rejected and the old password keeps working', async () => {
    const user = await register(appOpen);
    const res = await postJson(
      appOpen,
      '/auth/account/password',
      { currentPassword: 'NotTheRightOne1', newPassword: 'BrandNewP@ss1' },
      { Authorization: `Bearer ${user.token}` },
    );
    expect(res.status).toBe(401);
    const json = (await res.json()) as OkBody;
    expect(json.error).toBe('Invalid current password');

    const login = await postJson(appOpen, '/auth/login', {
      identifier: user.email,
      password: user.password,
    });
    expect(login.status).toBe(200);
  });

  test('successful change keeps the session valid but rotates the login password', async () => {
    const user = await register(appOpen);
    const newPassword = 'BrandNewP@ss1';

    const change = await postJson(
      appOpen,
      '/auth/account/password',
      { currentPassword: user.password, newPassword },
      { Authorization: `Bearer ${user.token}` },
    );
    expect(change.status).toBe(200);
    const changeJson = (await change.json()) as OkBody;
    expect(changeJson.ok).toBe(true);

    // Existing bearer token survives the password change.
    const me = await appOpen.request('/api/user/me', {
      headers: { Authorization: `Bearer ${user.token}` },
    });
    expect(me.status).toBe(200);
    const meJson = (await me.json()) as MeBody;
    expect(meJson.user?.email).toBe(user.email);

    // Old password no longer logs in; the new one does.
    const oldLogin = await postJson(appOpen, '/auth/login', {
      identifier: user.email,
      password: user.password,
    });
    expect(oldLogin.status).toBe(401);

    const newLogin = await postJson(appOpen, '/auth/login', {
      identifier: user.email,
      password: newPassword,
    });
    expect(newLogin.status).toBe(200);
    const newLoginJson = (await newLogin.json()) as AuthBody;
    expect(newLoginJson.token).toBeTruthy();
  });
});

// ---------------------------------------------------------------------------
// Token lifecycle
// ---------------------------------------------------------------------------

describe('Auth token lifecycle', () => {
  test('/api/user/me with a garbage token returns 401 {user: null}', async () => {
    const res = await appOpen.request('/api/user/me', {
      headers: { Authorization: 'Bearer definitely-not-a-real-token' },
    });
    expect(res.status).toBe(401);
    const json = (await res.json()) as MeBody;
    expect(json.user).toBeNull();
  });

  test('/api/user/me without any credentials returns 401 {user: null}', async () => {
    const res = await appOpen.request('/api/user/me');
    expect(res.status).toBe(401);
    const json = (await res.json()) as MeBody;
    expect(json.user).toBeNull();
  });

  test('logout invalidates the bearer token', async () => {
    const user = await register(appOpen);

    const before = await appOpen.request('/api/user/me', {
      headers: { Authorization: `Bearer ${user.token}` },
    });
    expect(before.status).toBe(200);

    const logout = await appOpen.request('/auth/logout', {
      method: 'POST',
      headers: { Authorization: `Bearer ${user.token}` },
    });
    expect(logout.status).toBe(200);
    const logoutJson = (await logout.json()) as OkBody;
    expect(logoutJson.ok).toBe(true);

    const after = await appOpen.request('/api/user/me', {
      headers: { Authorization: `Bearer ${user.token}` },
    });
    expect(after.status).toBe(401);
    const afterJson = (await after.json()) as MeBody;
    expect(afterJson.user).toBeNull();
  });
});
