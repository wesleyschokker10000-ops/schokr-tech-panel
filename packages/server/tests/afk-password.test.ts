/**
 * Tests for:
 *   modules/rewards/routes/afk.ts      (start / heartbeat / stop presence flow)
 *   modules/tenants/routes/password.ts (get / set / rotate tenant SFTP password)
 *
 * Hermetic: a fake Pterodactyl panel is installed on globalThis.fetch
 * (the server-startup.test.ts pattern), so registration and password
 * PATCHes never reach a live panel.
 *
 * The AFK accrual worker (modules/rewards/worker.ts) mints on private
 * setInterval ticks that are not exported, so earning state is asserted
 * through the redis-visible session state exposed by the routes
 * (afk stats on GET /tenants/:tenantId/rewards).
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { makeTestApp } from './helpers';
import { AFK_RATE_PER_MINUTE_CENTS, PARTY_MAX_MULTIPLIER, PARTY_STEP, PARTY_THRESHOLD } from '../lib/rewards/constants';

const PTERO_BASE = 'https://fake-panel.afk-password.test';
const originalFetch = globalThis.fetch;

interface FakePanelUser {
  id: number;
  email: string;
  password: string;
}

interface FakePanelState {
  nextUserId: number;
  createdUsers: FakePanelUser[];
  userPatches: Array<{ id: number; password: string }>;
}

function setupFakePanel(): FakePanelState {
  const state: FakePanelState = {
    nextUserId: 1,
    createdUsers: [],
    userPatches: [],
  };

  const json = (data: unknown, status = 200) =>
    new Response(JSON.stringify(data), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });

  const emptyList = () =>
    json({
      object: 'list',
      data: [],
      meta: { pagination: { total: 0, count: 0, per_page: 100000, current_page: 1, total_pages: 1 } },
    });

  const handle = (url: URL, method: string, bodyText: string | null): Response => {
    const pathname = url.pathname;

    if (
      method === 'GET' &&
      (pathname === '/api/application/nests' ||
        /^\/api\/application\/nests\/\d+\/eggs$/.test(pathname) ||
        pathname === '/api/application/servers')
    ) {
      return emptyList();
    }

    if (method === 'POST' && pathname === '/api/application/users') {
      const payload = (bodyText ? JSON.parse(bodyText) : {}) as { email?: string; password?: string };
      const user: FakePanelUser = {
        id: state.nextUserId++,
        email: String(payload.email ?? ''),
        password: String(payload.password ?? ''),
      };
      state.createdUsers.push(user);
      return json({ object: 'user', attributes: { id: user.id } }, 201);
    }

    const userMatch = pathname.match(/^\/api\/application\/users\/(\d+)$/);
    if (userMatch && method === 'PATCH') {
      const payload = (bodyText ? JSON.parse(bodyText) : {}) as { password?: string };
      state.userPatches.push({ id: Number(userMatch[1]), password: String(payload.password ?? '') });
      return json({});
    }
    if (userMatch && method === 'DELETE') {
      return new Response(null, { status: 204 });
    }

    return json({ error: 'Unhandled fake panel path', method, path: pathname + url.search }, 501);
  };

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const urlString =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : input instanceof Request
            ? input.url
            : String(input);
    if (!urlString.startsWith(PTERO_BASE)) {
      return originalFetch(input, init);
    }
    const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
    const bodyText =
      init?.body != null
        ? typeof init.body === 'string'
          ? init.body
          : String(init.body)
        : input instanceof Request
          ? await input.clone().text()
          : null;
    return handle(new URL(urlString), method, bodyText);
  }) as typeof fetch;

  return state;
}

// ---------------------------------------------------------------------------
// Response shapes (HTTP surface only)
// ---------------------------------------------------------------------------

interface ErrorBody {
  error?: string;
}

interface OkBody {
  ok?: boolean;
}

interface RewardsStatusBody {
  afk: {
    activeCount: number;
    ratePerMinuteCents: number;
    partyMultiplier: number;
    estimatedPerMinuteCents: number;
  };
}

interface PasswordBody {
  password?: string;
}

interface RoleApiBody {
  id: string;
}

// ---------------------------------------------------------------------------
// Harness
// ---------------------------------------------------------------------------

let fetcher: (request: Request) => Promise<Response>;
let panel: FakePanelState;
let seq = 0;

beforeAll(async () => {
  panel = setupFakePanel();
  const { app } = await makeTestApp({
    pterodactyl: { url: PTERO_BASE, apiKey: 'fake-app-key', clientKey: 'fake-client-key' },
  });
  fetcher = (request: Request) => Promise.resolve(app.fetch(request));
});

afterAll(() => {
  globalThis.fetch = originalFetch;
});

async function api(token: string | null, method: string, path: string, body?: unknown): Promise<Response> {
  const headers: Record<string, string> = {};
  if (token) headers['Authorization'] = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  return fetcher(
    new Request(`http://test${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }),
  );
}

async function registerUser(): Promise<{ token: string; userId: string; email: string }> {
  const suffix = `${(seq++).toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  const email = `afkpw_${suffix}@test.com`;
  const res = await api(null, 'POST', '/auth/register', {
    email,
    username: `afkpw_${suffix}`,
    password: 'P@ssw0rd123',
  });
  expect(res.status).toBe(201);
  const data = (await res.json()) as { token: string; userId: string };
  expect(data.token).toBeTruthy();
  return { token: data.token, userId: data.userId, email };
}

async function defaultTenantId(token: string): Promise<string> {
  const res = await api(token, 'GET', '/tenants');
  expect(res.status).toBe(200);
  const data = (await res.json()) as { items: Array<{ id: string }> };
  expect(data.items.length).toBeGreaterThan(0);
  return data.items[0].id;
}

async function afkStats(token: string, tenantId: string): Promise<RewardsStatusBody['afk']> {
  const res = await api(token, 'GET', `/tenants/${tenantId}/rewards`);
  expect(res.status).toBe(200);
  const data = (await res.json()) as RewardsStatusBody;
  return data.afk;
}

// ---------------------------------------------------------------------------
// (a) AFK presence lifecycle
// ---------------------------------------------------------------------------

describe('AFK presence (rewards/afk)', () => {
  test('start -> heartbeat -> status flow; stop clears the session', async () => {
    const user = await registerUser();
    const tenantId = await defaultTenantId(user.token);

    const before = await afkStats(user.token, tenantId);
    expect(before.ratePerMinuteCents).toBe(AFK_RATE_PER_MINUTE_CENTS);

    // Heartbeat before start: no active connection.
    let res = await api(user.token, 'POST', `/tenants/${tenantId}/rewards/afk/heartbeat`);
    expect(res.status).toBe(400);
    expect(((await res.json()) as ErrorBody).error).toBe('No active AFK connection');

    // Start registers presence; status (GET /rewards) reflects it.
    res = await api(user.token, 'POST', `/tenants/${tenantId}/rewards/afk/start`);
    expect(res.status).toBe(200);
    expect(((await res.json()) as OkBody).ok).toBe(true);

    const started = await afkStats(user.token, tenantId);
    expect(started.activeCount).toBe(before.activeCount + 1);

    // Heartbeat keeps the session alive.
    res = await api(user.token, 'POST', `/tenants/${tenantId}/rewards/afk/heartbeat`);
    expect(res.status).toBe(200);
    expect(((await res.json()) as OkBody).ok).toBe(true);

    const heartbeated = await afkStats(user.token, tenantId);
    expect(heartbeated.activeCount).toBe(before.activeCount + 1);

    // Stop clears presence and the connection marker.
    res = await api(user.token, 'POST', `/tenants/${tenantId}/rewards/afk/stop`);
    expect(res.status).toBe(200);
    expect(((await res.json()) as OkBody).ok).toBe(true);

    const stopped = await afkStats(user.token, tenantId);
    expect(stopped.activeCount).toBe(before.activeCount);

    res = await api(user.token, 'POST', `/tenants/${tenantId}/rewards/afk/heartbeat`);
    expect(res.status).toBe(400);
    expect(((await res.json()) as ErrorBody).error).toBe('No active AFK connection');
  });

  test('double start is rejected with 409; stop allows a fresh start', async () => {
    const user = await registerUser();
    const tenantId = await defaultTenantId(user.token);

    let res = await api(user.token, 'POST', `/tenants/${tenantId}/rewards/afk/start`);
    expect(res.status).toBe(200);

    res = await api(user.token, 'POST', `/tenants/${tenantId}/rewards/afk/start`);
    expect(res.status).toBe(409);
    expect(((await res.json()) as ErrorBody).error).toBe('You already have an AFK connection active');

    res = await api(user.token, 'POST', `/tenants/${tenantId}/rewards/afk/stop`);
    expect(res.status).toBe(200);

    // Stop cleared the connection marker, so start works again.
    res = await api(user.token, 'POST', `/tenants/${tenantId}/rewards/afk/start`);
    expect(res.status).toBe(200);

    res = await api(user.token, 'POST', `/tenants/${tenantId}/rewards/afk/stop`);
    expect(res.status).toBe(200);
  });

  test('party multiplier scales the per-minute estimate with global presence', async () => {
    const users = await Promise.all([registerUser(), registerUser(), registerUser(), registerUser()]);
    const sessions: Array<{ token: string; tenantId: string }> = [];
    for (const user of users) {
      const tenantId = await defaultTenantId(user.token);
      const res = await api(user.token, 'POST', `/tenants/${tenantId}/rewards/afk/start`);
      expect(res.status).toBe(200);
      sessions.push({ token: user.token, tenantId });
    }

    const stats = await afkStats(sessions[0].token, sessions[0].tenantId);
    expect(stats.activeCount).toBeGreaterThanOrEqual(users.length);
    const extra = Math.max(0, stats.activeCount - PARTY_THRESHOLD);
    const expectedMultiplier = Math.min(PARTY_MAX_MULTIPLIER, 1 + extra * PARTY_STEP);
    expect(stats.partyMultiplier).toBeCloseTo(expectedMultiplier, 10);
    expect(stats.estimatedPerMinuteCents).toBe(Math.round(AFK_RATE_PER_MINUTE_CENTS * expectedMultiplier));
    expect(stats.partyMultiplier).toBeGreaterThan(1);

    for (const session of sessions) {
      const res = await api(session.token, 'POST', `/tenants/${session.tenantId}/rewards/afk/stop`);
      expect(res.status).toBe(200);
    }
  });

  test('unauthenticated and non-member requests are rejected', async () => {
    const owner = await registerUser();
    const outsider = await registerUser();
    const tenantId = await defaultTenantId(owner.token);

    // requireMember conflates missing auth and non-membership into 403.
    for (const path of ['start', 'heartbeat', 'stop']) {
      const anon = await api(null, 'POST', `/tenants/${tenantId}/rewards/afk/${path}`);
      expect(anon.status).toBe(403);
      expect(((await anon.json()) as ErrorBody).error).toBe('Forbidden');

      const stranger = await api(outsider.token, 'POST', `/tenants/${tenantId}/rewards/afk/${path}`);
      expect(stranger.status).toBe(403);
      expect(((await stranger.json()) as ErrorBody).error).toBe('Forbidden');
    }
  });
});

// ---------------------------------------------------------------------------
// (b) Tenant SFTP password routes
// ---------------------------------------------------------------------------

describe('tenant password (tenants/password)', () => {
  test('GET decrypts the panel password created at registration', async () => {
    const owner = await registerUser();
    const tenantId = await defaultTenantId(owner.token);

    // Registration provisioned a panel user for the default tenant.
    const panelUser = panel.createdUsers.find((u) => u.email === `${tenantId}.${owner.email}`);
    expect(panelUser).toBeDefined();
    // createDefaultTenant mints randomBytes(14).toString('base64url') -> 19 chars.
    expect(panelUser!.password.length).toBe(19);

    const res = await api(owner.token, 'GET', `/tenants/${tenantId}/password`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as PasswordBody;
    expect(typeof body.password).toBe('string');
    expect(body.password!.length).toBeGreaterThan(0);
    expect(body.password).toBe(panelUser!.password);
  });

  test('member without team:settings:view is denied; default member can view', async () => {
    const owner = await registerUser();
    const limited = await registerUser();
    const regular = await registerUser();
    const tenantId = await defaultTenantId(owner.token);

    let res = await api(owner.token, 'POST', `/tenants/${tenantId}/roles`, {
      name: 'No Settings',
      permissions: ['dashboard:view'],
    });
    expect(res.status).toBe(200);
    const role = (await res.json()) as RoleApiBody;
    expect(role.id).toBeTruthy();

    res = await api(owner.token, 'POST', `/tenants/${tenantId}/members/by-email`, {
      email: limited.email,
      role: `role:${role.id}`,
    });
    expect(res.status).toBe(200);
    res = await api(owner.token, 'POST', `/tenants/${tenantId}/members/by-email`, { email: regular.email });
    expect(res.status).toBe(200);

    // Custom role lacks team:settings:view -> 403.
    res = await api(limited.token, 'GET', `/tenants/${tenantId}/password`);
    expect(res.status).toBe(403);
    expect(((await res.json()) as ErrorBody).error).toBe('Forbidden');

    // Default member role includes team:settings:view -> 200.
    res = await api(regular.token, 'GET', `/tenants/${tenantId}/password`);
    expect(res.status).toBe(200);

    // Unauthenticated -> 403 from the permission guard.
    res = await api(null, 'GET', `/tenants/${tenantId}/password`);
    expect(res.status).toBe(403);
  });

  test('POST set and rotate change the password on the panel and at rest', async () => {
    const owner = await registerUser();
    const tenantId = await defaultTenantId(owner.token);
    const panelUser = panel.createdUsers.find((u) => u.email === `${tenantId}.${owner.email}`);
    expect(panelUser).toBeDefined();

    // Validation: too short.
    let res = await api(owner.token, 'POST', `/tenants/${tenantId}/password`, { password: 'short' });
    expect(res.status).toBe(400);
    expect(((await res.json()) as ErrorBody).error).toBe('Password must be 8-128 characters');

    // Explicit set: PATCHes the panel user and re-encrypts at rest.
    const explicit = 'NewSftpPassw0rd!';
    res = await api(owner.token, 'POST', `/tenants/${tenantId}/password`, { password: explicit });
    expect(res.status).toBe(200);
    expect(((await res.json()) as OkBody).ok).toBe(true);

    const setPatch = panel.userPatches.find((p) => p.id === panelUser!.id && p.password === explicit);
    expect(setPatch).toBeDefined();

    res = await api(owner.token, 'GET', `/tenants/${tenantId}/password`);
    expect(res.status).toBe(200);
    expect(((await res.json()) as PasswordBody).password).toBe(explicit);

    // Rotate: returns a fresh generated password and PATCHes the panel again.
    res = await api(owner.token, 'POST', `/tenants/${tenantId}/password/rotate`);
    expect(res.status).toBe(200);
    const rotated = (await res.json()) as PasswordBody;
    expect(typeof rotated.password).toBe('string');
    expect(rotated.password!.length).toBe(24);
    expect(rotated.password).not.toBe(explicit);

    const rotatePatch = panel.userPatches.find((p) => p.id === panelUser!.id && p.password === rotated.password);
    expect(rotatePatch).toBeDefined();

    res = await api(owner.token, 'GET', `/tenants/${tenantId}/password`);
    expect(res.status).toBe(200);
    expect(((await res.json()) as PasswordBody).password).toBe(rotated.password);
  });

  test('set and rotate require team:settings:manage', async () => {
    const owner = await registerUser();
    const member = await registerUser();
    const tenantId = await defaultTenantId(owner.token);

    let res = await api(owner.token, 'POST', `/tenants/${tenantId}/members/by-email`, { email: member.email });
    expect(res.status).toBe(200);

    // Default member role lacks team:settings:manage.
    res = await api(member.token, 'POST', `/tenants/${tenantId}/password`, { password: 'MemberSetAttempt1' });
    expect(res.status).toBe(403);
    res = await api(member.token, 'POST', `/tenants/${tenantId}/password/rotate`);
    expect(res.status).toBe(403);

    // The owner's password is untouched by the denied attempts.
    const panelUser = panel.createdUsers.find((u) => u.email === `${tenantId}.${owner.email}`);
    expect(panelUser).toBeDefined();
    res = await api(owner.token, 'GET', `/tenants/${tenantId}/password`);
    expect(res.status).toBe(200);
    expect(((await res.json()) as PasswordBody).password).toBe(panelUser!.password);
  });
});
