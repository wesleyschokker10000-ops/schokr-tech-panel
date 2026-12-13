/**
 * modules/servers authorization + validation tests.
 *
 * Hermetic: a fake Pterodactyl panel is served via Bun.serve on a loopback
 * port and the app is pointed at it (registration, egg sync, server create
 * and file listings all terminate there). No live panel is ever reached.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { makeTestApp } from './helpers';
import { recordObservations } from '../lib/analytics/store';
import type { HeliaDBClient } from '../db';
let analyticsDb: HeliaDBClient;

const EGG_ID = 42;
const LOCATION_SLUG = 'rbac-loc';
const PKG = { memoryMb: 2048, diskMb: 4096, cpuPercent: 200, serverSlots: 2 };

interface FakePanelState {
  nextServerId: number;
  nextUserId: number;
  serverCreateCalls: number;
  /** server identifiers whose file listing was requested, in order */
  fileListCalls: string[];
}

function startFakePanel() {
  const state: FakePanelState = {
    nextServerId: 1,
    nextUserId: 1,
    serverCreateCalls: 0,
    fileListCalls: [],
  };

  const json = (data: unknown, status = 200): Response =>
    new Response(JSON.stringify(data), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });

  const server = Bun.serve({
    port: 0,
    fetch(req: Request): Response {
      const url = new URL(req.url);
      const pathname = url.pathname;
      const method = req.method.toUpperCase();

      // The fixture's first linked account is explicitly a panel administrator.
      if (method === 'GET' && pathname === '/api/application/users') return json({ data: [] });
      if (method === 'GET' && /^\/api\/application\/users\/\d+$/.test(pathname))
        return json({ attributes: { id: Number(pathname.split('/').at(-1)), root_admin: pathname.endsWith('/1') } });
      // Application API: egg sync
      if (method === 'GET' && pathname === '/api/application/nests') {
        return json({ data: [{ object: 'nest', attributes: { id: 1, name: 'Test Nest' } }] });
      }
      if (method === 'GET' && pathname === '/api/application/nests/1/eggs') {
        return json({
          data: [
            {
              object: 'egg',
              attributes: {
                id: EGG_ID,
                name: 'Python',
                docker_image: 'quay.io/test/python:latest',
                startup: 'python {{PY_SCRIPT}}',
                relationships: {
                  variables: {
                    data: [
                      {
                        object: 'egg_variable',
                        attributes: {
                          id: 1,
                          env_variable: 'PY_SCRIPT',
                          name: 'Python Script',
                          description: 'Main script',
                          default_value: 'main.py',
                          rules: '',
                          user_viewable: true,
                          user_editable: true,
                        },
                      },
                    ],
                  },
                },
              },
            },
          ],
        });
      }

      // Application API: tenant user lifecycle (registration creates one)
      if (method === 'POST' && pathname === '/api/application/users') {
        return json({ object: 'user', attributes: { id: state.nextUserId++ } }, 201);
      }
      if (method === 'DELETE' && /^\/api\/application\/users\/\d+$/.test(pathname)) {
        return new Response(null, { status: 204 });
      }

      // Application API: server create / listing
      if (method === 'POST' && pathname === '/api/application/servers') {
        const id = state.nextServerId++;
        state.serverCreateCalls += 1;
        return json({
          object: 'server',
          attributes: { id, uuid: `uuid-${id}`, identifier: `ident${id}`, name: `Server ${id}` },
        });
      }
      if (method === 'GET' && pathname === '/api/application/servers') {
        return json({ data: [] });
      }

      // Client API: file listing
      const filesMatch = pathname.match(/^\/api\/client\/servers\/([^/]+)\/files\/list$/);
      if (method === 'GET' && filesMatch) {
        state.fileListCalls.push(filesMatch[1] ?? '');
        return json({
          data: [
            {
              object: 'file_object',
              attributes: {
                name: 'server.properties',
                mode: '-rw-r--r--',
                size: 1024,
                is_file: true,
                is_symlink: false,
                mime: 'text/plain',
                modified_at: '2026-01-01T00:00:00Z',
              },
            },
            {
              object: 'file_object',
              attributes: {
                name: 'plugins',
                mode: 'drwxr-xr-x',
                size: 0,
                is_file: false,
                is_symlink: false,
                mime: 'inode/directory',
                modified_at: '2026-01-01T00:00:00Z',
              },
            },
          ],
        });
      }

      return json({ error: 'Unhandled fake panel path', method, path: pathname }, 501);
    },
  });

  return { server, state, url: `http://127.0.0.1:${server.port}` };
}

let panel: ReturnType<typeof startFakePanel>;
let fetcher: (request: Request) => Promise<Response>;

function api(method: string, path: string, token?: string, body?: unknown): Promise<Response> {
  const headers: Record<string, string> = {};
  if (token) headers['Authorization'] = `Bearer ${token}`;
  let payload: string | undefined;
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  return fetcher(new Request(`http://test${path}`, { method, headers, body: payload }));
}

async function registerUser(): Promise<{ token: string; userId: string; email: string }> {
  const email = `rbac_${Math.random().toString(36).slice(2)}@test.com`;
  const username = `rbac_${Math.random().toString(36).slice(2, 10)}`;
  const res = await api('POST', '/auth/register', undefined, {
    email,
    username,
    password: 'P@ssw0rd123',
  });
  expect(res.status).toBe(201);
  const json = (await res.json()) as { token: string; userId: string };
  return { token: json.token, userId: json.userId, email };
}

async function getDefaultTenant(token: string): Promise<string> {
  const res = await api('GET', '/tenants', token);
  expect(res.status).toBe(200);
  const json = (await res.json()) as { items: Array<{ id: string }> };
  const tenantId = json.items[0]?.id;
  expect(tenantId).toBeTruthy();
  return tenantId;
}

function validCreateBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    name: 'rbac-server',
    eggId: EGG_ID,
    memoryMb: 256,
    diskMb: 256,
    cpuPercent: 50,
    location: LOCATION_SLUG,
    ...overrides,
  };
}

async function createServer(
  token: string,
  tenantId: string,
  name: string,
): Promise<{ id: string; pteroServerId: number }> {
  const res = await api('POST', `/tenants/${tenantId}/servers`, token, validCreateBody({ name }));
  expect(res.status).toBe(200);
  const json = (await res.json()) as { id: string; pteroServerId: number };
  expect(json.id).toBeTruthy();
  return { id: json.id, pteroServerId: Number(json.pteroServerId) };
}

async function createRole(
  ownerToken: string,
  tenantId: string,
  opts: { name: string; permissions: string[]; serverIds: string[] },
): Promise<string> {
  const res = await api('POST', `/tenants/${tenantId}/roles`, ownerToken, opts);
  expect(res.status).toBe(200);
  const json = (await res.json()) as { id: string };
  expect(json.id).toBeTruthy();
  return json.id;
}

async function addMemberWithRole(
  ownerToken: string,
  tenantId: string,
  memberUserId: string,
  roleId: string,
): Promise<void> {
  const res = await api('POST', `/tenants/${tenantId}/members`, ownerToken, {
    userId: memberUserId,
    role: `role:${roleId}`,
  });
  expect(res.status).toBe(200);
}

beforeAll(async () => {
  panel = startFakePanel();
  const { app, db } = await makeTestApp({
    pterodactyl: { url: panel.url, apiKey: 'test-app-key', clientKey: 'test-client-key' },
    locations: [{ id: 1, slug: LOCATION_SLUG, name: 'RBAC Test Location' }],
    packages: { defaultPackage: 'free', maxTenantsDefault: 2, items: { free: PKG } },
    // No background/startup jobs: eggs are synced explicitly below so the
    // suite has no race against the fire-and-forget startup run.
    jobs: { enabled: false },
  });
  analyticsDb = db.client;
  fetcher = (request: Request) => Promise.resolve(app.fetch(request));

  // First registered user is the instance admin; use it to sync eggs from
  // the fake panel so server creation can resolve EGG_ID deterministically.
  const admin = await registerUser();
  const syncRes = await api('POST', '/admin/jobs/eggs/sync', admin.token);
  expect(syncRes.status).toBe(200);
  const syncJson = (await syncRes.json()) as { ok: boolean; count: number };
  expect(syncJson.count).toBe(1);
});

afterAll(() => {
  panel.server.stop(true);
});

describe('server create payload validation', () => {
  let token: string;
  let tenantId: string;

  beforeAll(async () => {
    const user = await registerUser();
    token = user.token;
    tenantId = await getDefaultTenant(token);
  });

  const invalidCases: Array<{ label: string; overrides: Record<string, unknown> }> = [
    { label: 'negative memoryMb', overrides: { memoryMb: -512 } },
    { label: 'fractional memoryMb', overrides: { memoryMb: 512.5 } },
    { label: 'NaN memoryMb', overrides: { memoryMb: 'not-a-number' } },
    { label: 'zero memoryMb', overrides: { memoryMb: 0 } },
    { label: 'negative diskMb', overrides: { diskMb: -1 } },
    { label: 'fractional cpuPercent', overrides: { cpuPercent: 50.5 } },
    { label: 'non-numeric eggId', overrides: { eggId: 'abc' } },
    { label: 'fractional eggId', overrides: { eggId: 1.5 } },
    { label: 'empty name', overrides: { name: '' } },
    { label: 'missing location', overrides: { location: '' } },
  ];

  for (const { label, overrides } of invalidCases) {
    test(`rejects ${label} with 400 and never calls the panel`, async () => {
      const callsBefore = panel.state.serverCreateCalls;
      const res = await api('POST', `/tenants/${tenantId}/servers`, token, validCreateBody(overrides));
      expect(res.status).toBe(400);
      const json = (await res.json()) as { error: string };
      expect(json.error).toBe('Invalid payload');
      expect(panel.state.serverCreateCalls).toBe(callsBefore);
    });
  }

  test('rejects an empty body with 400', async () => {
    const res = await api('POST', `/tenants/${tenantId}/servers`, token, {});
    expect(res.status).toBe(400);
    const json = (await res.json()) as { error: string };
    expect(json.error).toBe('Invalid payload');
  });

  test('rejects an unknown location with 400', async () => {
    const res = await api(
      'POST',
      `/tenants/${tenantId}/servers`,
      token,
      validCreateBody({ location: 'no-such-place' }),
    );
    expect(res.status).toBe(400);
    const json = (await res.json()) as { error: string };
    expect(json.error).toBe('Invalid location');
  });
});

describe('server create resource limits', () => {
  test('memory request beyond the package cap is rejected with empty usage', async () => {
    const user = await registerUser();
    const tenantId = await getDefaultTenant(user.token);
    const callsBefore = panel.state.serverCreateCalls;
    const res = await api(
      'POST',
      `/tenants/${tenantId}/servers`,
      user.token,
      validCreateBody({ memoryMb: PKG.memoryMb + 1 }),
    );
    expect(res.status).toBe(400);
    const json = (await res.json()) as { error: string };
    expect(json.error).toBe('Insufficient resources');
    expect(panel.state.serverCreateCalls).toBe(callsBefore);
  });

  test('disk request beyond the package cap is rejected with empty usage', async () => {
    const user = await registerUser();
    const tenantId = await getDefaultTenant(user.token);
    const res = await api(
      'POST',
      `/tenants/${tenantId}/servers`,
      user.token,
      validCreateBody({ diskMb: PKG.diskMb + 1 }),
    );
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe('Insufficient resources');
  });

  test('cpu request beyond the package cap is rejected with empty usage', async () => {
    const user = await registerUser();
    const tenantId = await getDefaultTenant(user.token);
    const res = await api(
      'POST',
      `/tenants/${tenantId}/servers`,
      user.token,
      validCreateBody({ cpuPercent: PKG.cpuPercent + 1 }),
    );
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe('Insufficient resources');
  });

  test('exhausting server slots rejects the next create', async () => {
    const user = await registerUser();
    const tenantId = await getDefaultTenant(user.token);
    // PKG.serverSlots is 2: both small creates fit every other resource cap.
    await createServer(user.token, tenantId, 'slot-1');
    await createServer(user.token, tenantId, 'slot-2');

    const callsBefore = panel.state.serverCreateCalls;
    const res = await api('POST', `/tenants/${tenantId}/servers`, user.token, validCreateBody({ name: 'slot-3' }));
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe('Insufficient resources');
    expect(panel.state.serverCreateCalls).toBe(callsBefore);
  });
});

describe('servers list scoping', () => {
  let ownerToken: string;
  let tenantId: string;
  let serverA: { id: string; pteroServerId: number };
  let serverB: { id: string; pteroServerId: number };
  let emptyScopeToken: string;
  let singleScopeToken: string;

  beforeAll(async () => {
    const owner = await registerUser();
    ownerToken = owner.token;
    tenantId = await getDefaultTenant(ownerToken);
    serverA = await createServer(ownerToken, tenantId, 'scope-a');
    serverB = await createServer(ownerToken, tenantId, 'scope-b');

    const emptyScopeMember = await registerUser();
    emptyScopeToken = emptyScopeMember.token;
    const emptyRoleId = await createRole(ownerToken, tenantId, {
      name: 'No Servers',
      permissions: ['servers:view'],
      serverIds: [],
    });
    await addMemberWithRole(ownerToken, tenantId, emptyScopeMember.userId, emptyRoleId);

    const singleScopeMember = await registerUser();
    singleScopeToken = singleScopeMember.token;
    const singleRoleId = await createRole(ownerToken, tenantId, {
      name: 'Server A Only',
      permissions: ['servers:view'],
      serverIds: [serverA.id],
    });
    await addMemberWithRole(ownerToken, tenantId, singleScopeMember.userId, singleRoleId);
  });

  test('owner sees all tenant servers', async () => {
    const res = await api('GET', `/tenants/${tenantId}/servers`, ownerToken);
    expect(res.status).toBe(200);
    const json = (await res.json()) as { items: Array<{ id: string }> };
    const ids = json.items.map((s) => s.id).toSorted();
    expect(ids).toEqual([serverA.id, serverB.id].toSorted());
  });

  test('custom role limited to serverIds [] sees an empty list', async () => {
    const res = await api('GET', `/tenants/${tenantId}/servers`, emptyScopeToken);
    expect(res.status).toBe(200);
    const json = (await res.json()) as { items: Array<{ id: string }> };
    expect(json.items).toEqual([]);
  });

  test('custom role scoped to one server sees only that server', async () => {
    const res = await api('GET', `/tenants/${tenantId}/servers`, singleScopeToken);
    expect(res.status).toBe(200);
    const json = (await res.json()) as { items: Array<{ id: string }> };
    expect(json.items.length).toBe(1);
    expect(json.items[0]?.id).toBe(serverA.id);
  });

  test('non-member gets 403 for the tenant server list', async () => {
    const outsider = await registerUser();
    const res = await api('GET', `/tenants/${tenantId}/servers`, outsider.token);
    expect(res.status).toBe(403);
  });

  test('unauthenticated request gets 403 for the tenant server list', async () => {
    const res = await api('GET', `/tenants/${tenantId}/servers`);
    expect(res.status).toBe(403);
  });
});

describe('per-server permission middleware', () => {
  let ownerToken: string;
  let tenantId: string;
  let serverA: { id: string; pteroServerId: number };
  let serverB: { id: string; pteroServerId: number };
  /** has servers:view + servers:files, scoped to serverA only */
  let scopedToken: string;
  /** has servers:view only (no files permission), scoped to serverA */
  let viewOnlyToken: string;

  beforeAll(async () => {
    const owner = await registerUser();
    ownerToken = owner.token;
    tenantId = await getDefaultTenant(ownerToken);
    serverA = await createServer(ownerToken, tenantId, 'files-a');
    serverB = await createServer(ownerToken, tenantId, 'files-b');

    const scopedMember = await registerUser();
    scopedToken = scopedMember.token;
    const scopedRoleId = await createRole(ownerToken, tenantId, {
      name: 'Files on A',
      permissions: ['servers:view', 'servers:files'],
      serverIds: [serverA.id],
    });
    await addMemberWithRole(ownerToken, tenantId, scopedMember.userId, scopedRoleId);

    const viewOnlyMember = await registerUser();
    viewOnlyToken = viewOnlyMember.token;
    const viewOnlyRoleId = await createRole(ownerToken, tenantId, {
      name: 'View Only A',
      permissions: ['servers:view'],
      serverIds: [serverA.id],
    });
    await addMemberWithRole(ownerToken, tenantId, viewOnlyMember.userId, viewOnlyRoleId);
  });

  test('scoped role lists files on its own server (200 with panel data)', async () => {
    const res = await api('GET', `/tenants/${tenantId}/servers/${serverA.id}/files`, scopedToken);
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      directory: string;
      items: Array<{ name: string; isFile: boolean; size: number }>;
    };
    expect(json.directory).toBe('/');
    expect(json.items.length).toBe(2);
    const names = json.items.map((f) => f.name).toSorted();
    expect(names).toEqual(['plugins', 'server.properties']);
    const file = json.items.find((f) => f.name === 'server.properties');
    expect(file?.isFile).toBe(true);
    expect(file?.size).toBe(1024);
    // The fake panel was queried for serverA's identifier.
    expect(panel.state.fileListCalls).toContain(`ident${serverA.pteroServerId}`);
  });

  test("scoped role gets 403 on another server's files and the panel is not called", async () => {
    const callsBefore = panel.state.fileListCalls.length;
    const res = await api('GET', `/tenants/${tenantId}/servers/${serverB.id}/files`, scopedToken);
    expect(res.status).toBe(403);
    const json = (await res.json()) as { error: string };
    expect(json.error).toBe('Forbidden');
    expect(panel.state.fileListCalls.length).toBe(callsBefore);
  });

  test("scoped role gets 403 on another server's details", async () => {
    const res = await api('GET', `/tenants/${tenantId}/servers/${serverB.id}/details`, scopedToken);
    expect(res.status).toBe(403);
  });

  test('view-only role gets 403 on files even for its own server', async () => {
    const callsBefore = panel.state.fileListCalls.length;
    const res = await api('GET', `/tenants/${tenantId}/servers/${serverA.id}/files`, viewOnlyToken);
    expect(res.status).toBe(403);
    expect(panel.state.fileListCalls.length).toBe(callsBefore);
  });

  test('add-on browsing and mutations require file permission and the correct server scope', async () => {
    for (const section of [
      'environment',
      'installed?kind=plugins',
      'search?kind=plugins',
      'versions/example?kind=plugins',
    ]) {
      expect(
        (await api('GET', `/tenants/${tenantId}/servers/${serverA.id}/addons/${section}`, viewOnlyToken)).status,
      ).toBe(403);
      expect(
        (await api('GET', `/tenants/${tenantId}/servers/${serverB.id}/addons/${section}`, scopedToken)).status,
      ).toBe(403);
    }
    for (const action of ['plan', 'install', 'uninstall', 'game-version']) {
      expect(
        (await api('POST', `/tenants/${tenantId}/servers/${serverA.id}/addons/${action}`, viewOnlyToken, {})).status,
      ).toBe(403);
      expect(
        (await api('POST', `/tenants/${tenantId}/servers/${serverB.id}/addons/${action}`, scopedToken, {})).status,
      ).toBe(403);
    }
  });

  test('software metadata and installations are scoped and require installation privileges', async () => {
    for (const path of ['software', 'software/paper/versions', 'software/paper/builds?gameVersion=26.3']) {
      expect((await api('GET', `/tenants/${tenantId}/servers/${serverB.id}/${path}`, scopedToken)).status).toBe(403);
    }
    for (const token of [scopedToken, viewOnlyToken]) {
      expect((await api('POST', `/tenants/${tenantId}/servers/${serverA.id}/software`, token, {})).status).toBe(403);
    }
  });

  test('scoped role without servers:create gets 403 on create', async () => {
    const callsBefore = panel.state.serverCreateCalls;
    const res = await api(
      'POST',
      `/tenants/${tenantId}/servers`,
      scopedToken,
      validCreateBody({ name: 'should-not-exist' }),
    );
    expect(res.status).toBe(403);
    expect(panel.state.serverCreateCalls).toBe(callsBefore);
  });

  test('scoped role without servers:delete gets 403 on delete of its own server', async () => {
    const res = await api('DELETE', `/tenants/${tenantId}/servers/${serverA.id}`, scopedToken);
    expect(res.status).toBe(403);
    // Server still visible to the owner afterwards.
    const listRes = await api('GET', `/tenants/${tenantId}/servers`, ownerToken);
    expect(listRes.status).toBe(200);
    const json = (await listRes.json()) as { items: Array<{ id: string }> };
    expect(json.items.map((s) => s.id)).toContain(serverA.id);
  });

  test('keeps the local record when the panel refuses deletion', async () => {
    // The fake panel intentionally returns 501 for DELETE.
    const res = await api('DELETE', `/tenants/${tenantId}/servers/${serverA.id}`, ownerToken);
    expect(res.status).toBe(502);
    const list = await api('GET', `/tenants/${tenantId}/servers`, ownerToken);
    const data = (await list.json()) as { items: Array<{ id: string }> };
    expect(data.items.map((server) => server.id)).toContain(serverA.id);
  });

  test('view-only users cannot cancel transfers', async () => {
    const res = await api(
      'POST',
      `/tenants/${tenantId}/servers/${serverA.id}/settings/transfer/cancel`,
      viewOnlyToken,
      {},
    );
    expect(res.status).toBe(403);
  });

  test('analytics are scoped to the requested server and include only recorded observations', async () => {
    const now = Date.now();
    await recordObservations(analyticsDb, 'sqlite', [
      {
        serverId: serverA.id,
        at: now - 60_000,
        nodeId: 1,
        state: 'running',
        cpu: 45,
        memory: 1024,
        disk: 2048,
        rxTotal: 100,
        txTotal: 200,
        uptime: 1000,
      },
    ]);
    const path = `/tenants/${tenantId}/servers/${serverA.id}/analytics?from=${now - 3600_000}&to=${now}`;
    const allowed = await api('GET', path, viewOnlyToken);
    expect(allowed.status).toBe(200);
    const body = (await allowed.json()) as {
      points: Array<{ cpuMax: number | null }>;
      firstCollectedAt: number;
      summary: { unknownMs: number };
    };
    expect(body.points.some((point) => point.cpuMax === 45)).toBe(true);
    expect(body.firstCollectedAt).toBe(now - 60_000);
    expect(body.summary.unknownMs).toBeGreaterThan(0);
    const forbidden = await api('GET', `/tenants/${tenantId}/servers/${serverB.id}/analytics`, viewOnlyToken);
    expect(forbidden.status).toBe(403);
    const invalid = await api(
      'GET',
      `/tenants/${tenantId}/servers/${serverA.id}/analytics?from=NaN&to=${now}`,
      ownerToken,
    );
    expect(invalid.status).toBe(400);
    const tooOld = await api('GET', `/tenants/${tenantId}/servers/${serverA.id}/analytics?from=0`, ownerToken);
    expect(tooOld.status).toBe(400);
  });

  test('bounds unusually fragmented analytics ranges and asks for a narrower filter', async () => {
    const now = Date.now();
    const periods = Array.from({ length: 2001 }, (_, i) => ({
      id: crypto.randomUUID(),
      serverId: serverB.id,
      fromAt: now - (2001 - i) * 60_000,
      toAt: now - (2000 - i) * 60_000,
      state: i % 2 ? 'running' : 'offline',
    }));
    await analyticsDb`INSERT INTO server_state_periods ${analyticsDb(periods)}`;
    const res = await api(
      'GET',
      `/tenants/${tenantId}/servers/${serverB.id}/analytics?from=${now - 3 * 86400_000}&to=${now}`,
      ownerToken,
    );
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string };
    expect(body.error).toContain('shorter time range');
  });

  test('owner can list files on any tenant server', async () => {
    const res = await api('GET', `/tenants/${tenantId}/servers/${serverB.id}/files`, ownerToken);
    expect(res.status).toBe(200);
    const json = (await res.json()) as { items: Array<{ name: string }> };
    expect(json.items.length).toBe(2);
    expect(panel.state.fileListCalls).toContain(`ident${serverB.pteroServerId}`);
  });
});
