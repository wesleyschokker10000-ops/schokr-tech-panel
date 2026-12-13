/**
 * Tenant member management + custom roles + RBAC enforcement.
 *
 * Covers modules/tenants/routes/members.ts, modules/tenants/routes/roles.ts and
 * the lib/tenants/rbac.ts permission model as observed through the HTTP surface.
 *
 * Hermetic: a fake Pterodactyl panel is installed on globalThis.fetch (the
 * server-startup.test.ts pattern) so registration / server creation /
 * ownership transfer never reach a live panel.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { makeTestApp } from './helpers';

const PTERO_BASE = 'https://fake-panel.members-roles.test';
const originalFetch = globalThis.fetch;

const NEST_ID = 1;
const EGG_ID = 7;
const LOCATION_SLUG = 'mr-test-loc';

interface FakeServer {
  id: number;
  uuid: string;
  identifier: string;
  name: string;
  environment: Record<string, string>;
  startup: string;
  dockerImage: string;
}

interface FakePanelState {
  servers: FakeServer[];
  nextServerId: number;
  nextUserId: number;
  createdUsers: Array<Record<string, unknown>>;
  userPatches: Array<{ id: number; body: Record<string, unknown> }>;
}

function setupFakePanel(): FakePanelState {
  const state: FakePanelState = {
    servers: [],
    nextServerId: 1,
    nextUserId: 1,
    createdUsers: [],
    userPatches: [],
  };

  const json = (data: unknown, status = 200) =>
    new Response(JSON.stringify(data), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });

  const eggVariableAttributes = (serverValue?: string) => ({
    id: 100,
    env_variable: 'MAIN_FILE',
    name: 'Main File',
    description: 'Entry point',
    default_value: 'index.js',
    ...(serverValue !== undefined ? { server_value: serverValue } : {}),
    rules: '',
    user_viewable: true,
    user_editable: true,
  });

  const handle = (url: URL, method: string, bodyText: string | null): Response => {
    const pathname = url.pathname;

    if (method === 'GET' && pathname === '/api/application/nests') {
      return json({ data: [{ object: 'nest', attributes: { id: NEST_ID, name: 'Fake Nest' } }] });
    }

    if (method === 'GET' && pathname === `/api/application/nests/${NEST_ID}/eggs`) {
      return json({
        data: [
          {
            object: 'egg',
            attributes: {
              id: EGG_ID,
              name: 'Fake Egg',
              docker_image: 'quay.io/fake/runtime:latest',
              startup: 'run {{MAIN_FILE}}',
              environment: { MAIN_FILE: 'index.js' },
              relationships: {
                variables: {
                  data: [{ object: 'egg_variable', attributes: eggVariableAttributes() }],
                },
              },
            },
          },
        ],
      });
    }

    if (method === 'GET' && pathname === '/api/application/servers') {
      return json({
        data: state.servers.map((s) => ({
          object: 'server',
          attributes: { id: s.id, uuid: s.uuid, identifier: s.identifier, name: s.name },
        })),
      });
    }

    if (method === 'POST' && pathname === '/api/application/servers') {
      const payload = (bodyText ? JSON.parse(bodyText) : {}) as {
        name?: string;
        environment?: Record<string, string>;
        startup?: string;
        docker_image?: string;
      };
      const id = state.nextServerId++;
      const server: FakeServer = {
        id,
        uuid: `fake-uuid-${id}`,
        identifier: `fake${id}`,
        name: payload.name ?? `Server ${id}`,
        environment: payload.environment ?? {},
        startup: payload.startup ?? 'run {{MAIN_FILE}}',
        dockerImage: payload.docker_image ?? 'quay.io/fake/runtime:latest',
      };
      state.servers.push(server);
      return json({
        object: 'server',
        attributes: { id: server.id, uuid: server.uuid, identifier: server.identifier, name: server.name },
      });
    }

    const detailsMatch = pathname.match(/^\/api\/application\/servers\/(\d+)$/);
    if (method === 'GET' && detailsMatch) {
      const server = state.servers.find((s) => s.id === Number(detailsMatch[1]));
      if (!server) return json({ error: 'Not found' }, 404);
      return json({
        object: 'server',
        attributes: {
          id: server.id,
          name: server.name,
          description: '',
          container: {
            startup_command: server.startup,
            image: server.dockerImage,
            environment: server.environment,
          },
        },
        relationships: {
          egg: { data: { object: 'egg', id: EGG_ID, attributes: { id: EGG_ID, name: 'Fake Egg' } } },
          variables: {
            data: [
              {
                object: 'egg_variable',
                attributes: eggVariableAttributes(server.environment['MAIN_FILE'] ?? 'index.js'),
              },
            ],
          },
          node: { attributes: { id: 1, name: 'Node-1', fqdn: 'node.fake', scheme: 'https', public: true } },
        },
      });
    }

    if (method === 'POST' && pathname === '/api/application/users') {
      const payload = (bodyText ? JSON.parse(bodyText) : {}) as Record<string, unknown>;
      state.createdUsers.push(payload);
      return json({ object: 'user', attributes: { id: state.nextUserId++ } }, 201);
    }

    const userMatch = pathname.match(/^\/api\/application\/users\/(\d+)$/);
    if (userMatch && method === 'PATCH') {
      state.userPatches.push({
        id: Number(userMatch[1]),
        body: (bodyText ? JSON.parse(bodyText) : {}) as Record<string, unknown>,
      });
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

interface MemberItem {
  userId: string;
  role: string;
  email: string | null;
  username: string | null;
  customRoleId: string | null;
  roleName: string;
}

interface AccessBody {
  role: string;
  roleName: string;
  customRoleId: string | null;
  permissions: string[];
  serverIds: string[];
  dashboardSections: string[];
}

/** tenant_roles row as serialized by the API (json columns are strings on sqlite) */
interface RoleApiBody {
  id: string;
  tenantId: string;
  name: string;
  description: string | null;
  permissions: unknown;
  serverIds: unknown;
  dashboardSections: unknown;
}

interface TenantItem {
  id: string;
  name: string;
  role: string;
  ownerUserId: string;
}

interface RegisteredUser {
  token: string;
  userId: string;
  email: string;
  username: string;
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
    locations: [{ id: 1, slug: LOCATION_SLUG, name: 'MR Test Location' }],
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

async function registerUser(): Promise<RegisteredUser> {
  const suffix = `${(seq++).toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  const email = `mr_${suffix}@test.com`;
  const username = `mr_${suffix}`;
  const res = await api(null, 'POST', '/auth/register', { email, username, password: 'P@ssw0rd123' });
  expect(res.status).toBe(201);
  const data = (await res.json()) as { token: string; userId: string };
  expect(data.token).toBeTruthy();
  expect(data.userId).toBeTruthy();
  return { token: data.token, userId: data.userId, email, username };
}

async function listTenants(token: string): Promise<TenantItem[]> {
  const res = await api(token, 'GET', '/tenants');
  expect(res.status).toBe(200);
  const data = (await res.json()) as { items: TenantItem[] };
  return data.items;
}

async function defaultTenantId(token: string): Promise<string> {
  const items = await listTenants(token);
  expect(items.length).toBeGreaterThan(0);
  return items[0].id;
}

async function listMembers(token: string, tenantId: string): Promise<MemberItem[]> {
  const res = await api(token, 'GET', `/tenants/${tenantId}/members`);
  expect(res.status).toBe(200);
  const data = (await res.json()) as { items: MemberItem[] };
  return data.items;
}

async function addMemberByEmail(token: string, tenantId: string, email: string, role?: string): Promise<void> {
  const res = await api(token, 'POST', `/tenants/${tenantId}/members/by-email`, role ? { email, role } : { email });
  expect(res.status).toBe(200);
}

async function createRole(
  token: string,
  tenantId: string,
  payload: {
    name: string;
    description?: string;
    permissions?: string[];
    serverIds?: string[];
    dashboardSections?: string[];
  },
): Promise<RoleApiBody> {
  const res = await api(token, 'POST', `/tenants/${tenantId}/roles`, payload);
  expect(res.status).toBe(200);
  const role = (await res.json()) as RoleApiBody;
  expect(role.id).toBeTruthy();
  return role;
}

async function getAccess(token: string, tenantId: string): Promise<AccessBody> {
  const res = await api(token, 'GET', `/tenants/${tenantId}/access`);
  expect(res.status).toBe(200);
  return (await res.json()) as AccessBody;
}

/** JSON columns arrive as serialized strings from sqlite; tolerate both. */
function parseJsonList(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((v) => String(v));
  if (typeof value === 'string') return (JSON.parse(value) as unknown[]).map((v) => String(v));
  return [];
}

/** Create a tenant server, retrying briefly while the startup egg sync lands. */
async function createServer(
  token: string,
  tenantId: string,
  name: string,
): Promise<{ id: string; pteroServerId: number }> {
  for (let attempt = 0; attempt < 80; attempt++) {
    const res = await api(token, 'POST', `/tenants/${tenantId}/servers`, {
      name,
      eggId: EGG_ID,
      memoryMb: 256,
      diskMb: 256,
      cpuPercent: 25,
      location: LOCATION_SLUG,
    });
    if (res.status === 200) {
      return (await res.json()) as { id: string; pteroServerId: number };
    }
    const err = (await res.json()) as ErrorBody;
    if (res.status === 400 && err.error === 'Unknown egg') {
      await new Promise((resolve) => {
        setTimeout(resolve, 25);
      });
      continue;
    }
    throw new Error(`server create failed: ${res.status} ${err.error ?? ''}`);
  }
  throw new Error('egg sync never completed; cannot create server');
}

// ---------------------------------------------------------------------------
// Member management
// ---------------------------------------------------------------------------

describe('tenant members', () => {
  test('owner adds member by email; member listing shows roles; member gains default access', async () => {
    const owner = await registerUser();
    const member = await registerUser();
    const tenantId = await defaultTenantId(owner.token);

    // Member registered first (fake panel created their tenant user), now add by email.
    await addMemberByEmail(owner.token, tenantId, member.email);

    const items = await listMembers(owner.token, tenantId);
    expect(items.length).toBe(2);

    const ownerRow = items.find((m) => m.userId === owner.userId);
    expect(ownerRow).toBeDefined();
    expect(ownerRow?.role).toBe('owner');
    expect(ownerRow?.roleName).toBe('Owner');
    expect(ownerRow?.customRoleId).toBeNull();
    expect(ownerRow?.email).toBe(owner.email);
    expect(ownerRow?.username).toBe(owner.username);

    const memberRow = items.find((m) => m.userId === member.userId);
    expect(memberRow).toBeDefined();
    expect(memberRow?.role).toBe('user');
    expect(memberRow?.roleName).toBe('Member');
    expect(memberRow?.customRoleId).toBeNull();
    expect(memberRow?.email).toBe(member.email);

    // The member now sees the tenant in their tenant list with role 'user'.
    const memberTenants = await listTenants(member.token);
    const joined = memberTenants.find((t) => t.id === tenantId);
    expect(joined).toBeDefined();
    expect(joined?.role).toBe('user');

    // Default member access: view permissions but no manage permissions.
    const access = await getAccess(member.token, tenantId);
    expect(access.role).toBe('user');
    expect(access.roleName).toBe('Member');
    expect(access.customRoleId).toBeNull();
    expect(access.permissions).toContain('team:members:view');
    expect(access.permissions).toContain('servers:view');
    expect(access.permissions).not.toContain('team:members:manage');
    expect(access.permissions).not.toContain('servers:create');
    expect(access.permissions).not.toContain('team:settings:manage');
    expect(access.serverIds).toEqual(['*']);

    // Re-adding an existing member must not change their role (INSERT OR IGNORE):
    // adding the owner again as 'user' must not downgrade the owner.
    await addMemberByEmail(owner.token, tenantId, owner.email, 'user');
    const after = await listMembers(owner.token, tenantId);
    expect(after.length).toBe(2);
    expect(after.find((m) => m.userId === owner.userId)?.role).toBe('owner');
  });

  test('add-member validation and access control', async () => {
    const owner = await registerUser();
    const member = await registerUser();
    const outsider = await registerUser();
    const tenantId = await defaultTenantId(owner.token);
    await addMemberByEmail(owner.token, tenantId, member.email);

    // Unknown email -> 404
    let res = await api(owner.token, 'POST', `/tenants/${tenantId}/members/by-email`, {
      email: 'nobody-here@test.com',
    });
    expect(res.status).toBe(404);
    expect(((await res.json()) as ErrorBody).error).toBe('User not found');

    // Unknown custom role -> 404 (and the user is NOT added)
    res = await api(owner.token, 'POST', `/tenants/${tenantId}/members/by-email`, {
      email: outsider.email,
      role: 'role:does-not-exist',
    });
    expect(res.status).toBe(404);
    expect(((await res.json()) as ErrorBody).error).toBe('Role not found');
    expect((await listMembers(owner.token, tenantId)).some((m) => m.userId === outsider.userId)).toBe(false);

    // Non-member cannot view or mutate
    res = await api(outsider.token, 'GET', `/tenants/${tenantId}/members`);
    expect(res.status).toBe(403);
    res = await api(outsider.token, 'POST', `/tenants/${tenantId}/members/by-email`, { email: outsider.email });
    expect(res.status).toBe(403);

    // No auth at all -> 403
    res = await api(null, 'GET', `/tenants/${tenantId}/members`);
    expect(res.status).toBe(403);

    // Plain member (default 'user' role) can view but cannot manage members.
    res = await api(member.token, 'GET', `/tenants/${tenantId}/members`);
    expect(res.status).toBe(200);
    res = await api(member.token, 'POST', `/tenants/${tenantId}/members/by-email`, { email: outsider.email });
    expect(res.status).toBe(403);
    res = await api(member.token, 'POST', `/tenants/${tenantId}/members`, { userId: outsider.userId });
    expect(res.status).toBe(403);
    res = await api(member.token, 'DELETE', `/tenants/${tenantId}/members/${owner.userId}`);
    expect(res.status).toBe(403);
    res = await api(member.token, 'PATCH', `/tenants/${tenantId}/members/${owner.userId}/role`, { role: 'user' });
    expect(res.status).toBe(403);
  });

  test('member with team:members:manage can add/remove, but never the owner or themselves', async () => {
    const owner = await registerUser();
    const manager = await registerUser();
    const target = await registerUser();
    const tenantId = await defaultTenantId(owner.token);

    const role = await createRole(owner.token, tenantId, {
      name: 'Manager',
      permissions: ['team:members:view', 'team:members:manage'],
      serverIds: ['*'],
    });
    await addMemberByEmail(owner.token, tenantId, manager.email, `role:${role.id}`);

    // A manager can grant their own restricted role; the default role has broader access.
    await addMemberByEmail(manager.token, tenantId, target.email, `role:${role.id}`);
    expect((await listMembers(manager.token, tenantId)).some((m) => m.userId === target.userId)).toBe(true);

    // Cannot remove the owner.
    let res = await api(manager.token, 'DELETE', `/tenants/${tenantId}/members/${owner.userId}`);
    expect(res.status).toBe(400);
    expect(((await res.json()) as ErrorBody).error).toBe('Owner cannot be removed');

    // Cannot remove themselves.
    res = await api(manager.token, 'DELETE', `/tenants/${tenantId}/members/${manager.userId}`);
    expect(res.status).toBe(400);
    expect(((await res.json()) as ErrorBody).error).toBe('Cannot remove yourself');

    // Can remove an ordinary member.
    res = await api(manager.token, 'DELETE', `/tenants/${tenantId}/members/${target.userId}`);
    expect(res.status).toBe(200);
    expect((await listMembers(manager.token, tenantId)).some((m) => m.userId === target.userId)).toBe(false);
  });

  test('removed member loses all tenant access', async () => {
    const owner = await registerUser();
    const member = await registerUser();
    const tenantId = await defaultTenantId(owner.token);
    await addMemberByEmail(owner.token, tenantId, member.email);

    // Member has access before removal.
    expect((await getAccess(member.token, tenantId)).role).toBe('user');

    const res = await api(owner.token, 'DELETE', `/tenants/${tenantId}/members/${member.userId}`);
    expect(res.status).toBe(200);

    // Tenant routes now 403 for the removed member.
    for (const path of [
      `/tenants/${tenantId}/members`,
      `/tenants/${tenantId}/access`,
      `/tenants/${tenantId}/roles`,
      `/tenants/${tenantId}/servers`,
      `/tenants/${tenantId}/audit`,
    ]) {
      const blocked = await api(member.token, 'GET', path);
      expect(blocked.status).toBe(403);
    }

    // Tenant gone from the member's tenant list; owner listing has 1 member.
    expect((await listTenants(member.token)).some((t) => t.id === tenantId)).toBe(false);
    const remaining = await listMembers(owner.token, tenantId);
    expect(remaining.length).toBe(1);
    expect(remaining[0].userId).toBe(owner.userId);
  });

  test('POST /tenants/:id/members rejects empty and nonexistent userIds', async () => {
    const owner = await registerUser();
    const tenantId = await defaultTenantId(owner.token);

    // Empty userId -> 400 (same envelope as the transfer route).
    let res = await api(owner.token, 'POST', `/tenants/${tenantId}/members`, {});
    expect(res.status).toBe(400);
    expect(((await res.json()) as ErrorBody).error).toBe('userId is required');

    // Nonexistent userId -> 404 (same envelope as by-email), and no row is inserted.
    res = await api(owner.token, 'POST', `/tenants/${tenantId}/members`, { userId: randomUUID() });
    expect(res.status).toBe(404);
    expect(((await res.json()) as ErrorBody).error).toBe('User not found');

    const items = await listMembers(owner.token, tenantId);
    expect(items.length).toBe(1);
    expect(items[0].userId).toBe(owner.userId);

    // A real userId still works.
    const member = await registerUser();
    res = await api(owner.token, 'POST', `/tenants/${tenantId}/members`, { userId: member.userId });
    expect(res.status).toBe(200);
    expect((await listMembers(owner.token, tenantId)).find((m) => m.userId === member.userId)?.role).toBe('user');
  });

  test('non-owner with team:members:manage cannot assign the owner role at add time', async () => {
    const owner = await registerUser();
    const manager = await registerUser();
    const target = await registerUser();
    const tenantId = await defaultTenantId(owner.token);

    const role = await createRole(owner.token, tenantId, {
      name: 'Escalator',
      permissions: ['team:members:view', 'team:members:manage'],
      serverIds: ['*'],
    });
    await addMemberByEmail(owner.token, tenantId, manager.email, `role:${role.id}`);

    // Privilege escalation attempt via by-email -> 403, same envelope as PATCH .../role.
    let res = await api(manager.token, 'POST', `/tenants/${tenantId}/members/by-email`, {
      email: target.email,
      role: 'owner',
    });
    expect(res.status).toBe(403);
    expect(((await res.json()) as ErrorBody).error).toBe('Only owners can assign owner role');

    // Same attempt via the userId variant -> 403.
    res = await api(manager.token, 'POST', `/tenants/${tenantId}/members`, {
      userId: target.userId,
      role: 'owner',
    });
    expect(res.status).toBe(403);
    expect(((await res.json()) as ErrorBody).error).toBe('Only owners can assign owner role');

    // The target was never added and the original owner is still the only owner.
    const items = await listMembers(owner.token, tenantId);
    expect(items.some((m) => m.userId === target.userId)).toBe(false);
    expect(items.filter((m) => m.role === 'owner').map((m) => m.userId)).toEqual([owner.userId]);

    // The manager can still add members with non-owner roles.
    await addMemberByEmail(manager.token, tenantId, target.email, `role:${role.id}`);
    expect((await listMembers(manager.token, tenantId)).find((m) => m.userId === target.userId)?.role).toBe(
      `role:${role.id}`,
    );
  });
});

// ---------------------------------------------------------------------------
// Custom roles + RBAC
// ---------------------------------------------------------------------------

describe('tenant custom roles', () => {
  test('owner creates a role: permissions sanitized, serverIds deduped, members can list roles', async () => {
    const owner = await registerUser();
    const member = await registerUser();
    const tenantId = await defaultTenantId(owner.token);
    await addMemberByEmail(owner.token, tenantId, member.email);

    // Owner-only creation.
    let res = await api(member.token, 'POST', `/tenants/${tenantId}/roles`, { name: 'Nope' });
    expect(res.status).toBe(403);

    // Name required.
    res = await api(owner.token, 'POST', `/tenants/${tenantId}/roles`, { name: '   ' });
    expect(res.status).toBe(400);
    expect(((await res.json()) as ErrorBody).error).toBe('Role name is required');

    const role = await createRole(owner.token, tenantId, {
      name: 'Support',
      description: 'Support staff',
      permissions: ['servers:view', 'team:logs:view', 'bogus:perm', 'servers:view'],
      serverIds: ['srv-a', 'srv-a', 'srv-b'],
      dashboardSections: ['*'],
    });
    expect(role.name).toBe('Support');
    expect(role.description).toBe('Support staff');
    expect(parseJsonList(role.permissions).toSorted()).toEqual(['servers:view', 'team:logs:view']);
    expect(parseJsonList(role.serverIds).toSorted()).toEqual(['srv-a', 'srv-b']);
    expect(parseJsonList(role.dashboardSections)).toEqual(['*']);

    // Members can list roles (requireMember, not owner).
    res = await api(member.token, 'GET', `/tenants/${tenantId}/roles`);
    expect(res.status).toBe(200);
    const list = (await res.json()) as { items: RoleApiBody[] };
    expect(list.items.some((r) => r.id === role.id)).toBe(true);
  });

  test('scoped custom role: allowed permission works, missing permission and out-of-scope server are 403', async () => {
    const owner = await registerUser();
    const member = await registerUser();
    const tenantId = await defaultTenantId(owner.token);
    await addMemberByEmail(owner.token, tenantId, member.email);

    const serverA = await createServer(owner.token, tenantId, 'Scoped A');
    const serverB = await createServer(owner.token, tenantId, 'Scoped B');

    const role = await createRole(owner.token, tenantId, {
      name: 'Limited',
      permissions: ['servers:view', 'servers:startup'],
      serverIds: [serverA.id],
    });

    // Assign by raw role id (parseRoleRef fallback path).
    let res = await api(owner.token, 'PATCH', `/tenants/${tenantId}/members/${member.userId}/role`, {
      role: role.id,
    });
    expect(res.status).toBe(200);
    const assigned = (await res.json()) as { ok: boolean; role: string; roleName: string; customRoleId: string | null };
    expect(assigned.ok).toBe(true);
    expect(assigned.role).toBe(`role:${role.id}`);
    expect(assigned.roleName).toBe('Limited');
    expect(assigned.customRoleId).toBe(role.id);

    // Member listing reflects the custom role.
    const items = await listMembers(owner.token, tenantId);
    const memberRow = items.find((m) => m.userId === member.userId);
    expect(memberRow?.role).toBe(`role:${role.id}`);
    expect(memberRow?.roleName).toBe('Limited');
    expect(memberRow?.customRoleId).toBe(role.id);

    // /access reflects scoped permissions.
    const access = await getAccess(member.token, tenantId);
    expect(access.role).toBe(`role:${role.id}`);
    expect(access.roleName).toBe('Limited');
    expect(access.permissions.toSorted()).toEqual(['servers:startup', 'servers:view']);
    expect(access.serverIds).toEqual([serverA.id]);

    // Allowed: server listing is filtered to the scoped server.
    res = await api(member.token, 'GET', `/tenants/${tenantId}/servers`);
    expect(res.status).toBe(200);
    const servers = (await res.json()) as { items: Array<{ id: string }> };
    expect(servers.items.map((s) => s.id)).toEqual([serverA.id]);

    // Allowed: startup view on the in-scope server.
    res = await api(member.token, 'GET', `/tenants/${tenantId}/servers/${serverA.id}/startup`);
    expect(res.status).toBe(200);
    const startup = (await res.json()) as { startup?: string };
    expect(startup.startup).toBeDefined();

    // Out-of-scope server: same permission, different serverId -> 403.
    res = await api(member.token, 'GET', `/tenants/${tenantId}/servers/${serverB.id}/startup`);
    expect(res.status).toBe(403);

    // Missing permissions -> 403 (even on the in-scope server).
    res = await api(member.token, 'GET', `/tenants/${tenantId}/servers/${serverA.id}/network/allocations`);
    expect(res.status).toBe(403);
    res = await api(member.token, 'POST', `/tenants/${tenantId}/servers`, {
      name: 'Nope',
      eggId: EGG_ID,
      memoryMb: 256,
      diskMb: 256,
      cpuPercent: 25,
      location: LOCATION_SLUG,
    });
    expect(res.status).toBe(403);

    // Team permissions absent from the role -> 403.
    res = await api(member.token, 'GET', `/tenants/${tenantId}/members`);
    expect(res.status).toBe(403);
    res = await api(member.token, 'GET', `/tenants/${tenantId}/audit`);
    expect(res.status).toBe(403);
    res = await api(member.token, 'POST', `/tenants/${tenantId}/members/by-email`, { email: owner.email });
    expect(res.status).toBe(403);

    // Owner still sees everything.
    res = await api(owner.token, 'GET', `/tenants/${tenantId}/servers`);
    expect(res.status).toBe(200);
    const ownerServers = (await res.json()) as { items: Array<{ id: string }> };
    expect(ownerServers.items.map((s) => s.id).toSorted()).toEqual([serverA.id, serverB.id].toSorted());
  });

  test('custom role can be assigned at add time via role:<id> reference', async () => {
    const owner = await registerUser();
    const member = await registerUser();
    const tenantId = await defaultTenantId(owner.token);

    const role = await createRole(owner.token, tenantId, {
      name: 'Auditor',
      permissions: ['team:logs:view'],
      serverIds: [],
    });
    await addMemberByEmail(owner.token, tenantId, member.email, `role:${role.id}`);

    const memberRow = (await listMembers(owner.token, tenantId)).find((m) => m.userId === member.userId);
    expect(memberRow?.roleName).toBe('Auditor');
    expect(memberRow?.customRoleId).toBe(role.id);

    // Allowed permission works...
    let res = await api(member.token, 'GET', `/tenants/${tenantId}/audit`);
    expect(res.status).toBe(200);
    // ...missing permission is 403.
    res = await api(member.token, 'GET', `/tenants/${tenantId}/members`);
    expect(res.status).toBe(403);
  });

  test('role updates apply live and role deletion revokes assigned members permissions', async () => {
    const owner = await registerUser();
    const member = await registerUser();
    const tenantId = await defaultTenantId(owner.token);

    const role = await createRole(owner.token, tenantId, {
      name: 'Shifting',
      permissions: ['team:logs:view'],
      serverIds: ['*'],
    });
    await addMemberByEmail(owner.token, tenantId, member.email, role.id);

    let res = await api(member.token, 'GET', `/tenants/${tenantId}/audit`);
    expect(res.status).toBe(200);
    res = await api(member.token, 'GET', `/tenants/${tenantId}/members`);
    expect(res.status).toBe(403);

    // Non-owner cannot edit or delete roles.
    res = await api(member.token, 'PATCH', `/tenants/${tenantId}/roles/${role.id}`, { name: 'Hijack' });
    expect(res.status).toBe(403);
    res = await api(member.token, 'DELETE', `/tenants/${tenantId}/roles/${role.id}`);
    expect(res.status).toBe(403);

    // Owner PATCH of unknown role -> 404.
    res = await api(owner.token, 'PATCH', `/tenants/${tenantId}/roles/${randomUUID()}`, { name: 'X' });
    expect(res.status).toBe(404);

    // Swap the role's permissions; the member's effective access changes immediately.
    res = await api(owner.token, 'PATCH', `/tenants/${tenantId}/roles/${role.id}`, {
      name: 'Shifted',
      permissions: ['team:members:view'],
    });
    expect(res.status).toBe(200);
    const updated = (await res.json()) as RoleApiBody;
    expect(updated.name).toBe('Shifted');
    expect(parseJsonList(updated.permissions)).toEqual(['team:members:view']);

    res = await api(member.token, 'GET', `/tenants/${tenantId}/members`);
    expect(res.status).toBe(200);
    res = await api(member.token, 'GET', `/tenants/${tenantId}/audit`);
    expect(res.status).toBe(403);
    expect((await getAccess(member.token, tenantId)).roleName).toBe('Shifted');

    // Delete the role: assigned members retain no privileges until reassigned.
    res = await api(owner.token, 'DELETE', `/tenants/${tenantId}/roles/${role.id}`);
    expect(res.status).toBe(200);
    res = await api(owner.token, 'GET', `/tenants/${tenantId}/roles`);
    expect(res.status).toBe(200);
    const roles = (await res.json()) as { items: RoleApiBody[] };
    expect(roles.items.some((r) => r.id === role.id)).toBe(false);

    const access = await getAccess(member.token, tenantId);
    expect(access.role).toBe('user');
    expect(access.roleName).toBe('Member');
    expect(access.customRoleId).toBeNull();
    expect(access.permissions).toEqual([]);
    expect(access.serverIds).toEqual([]);

    const memberRow = (await listMembers(owner.token, tenantId)).find((m) => m.userId === member.userId);
    expect(memberRow?.role).toBe(`role:${role.id}`);
    expect(memberRow?.roleName).toBe('Custom role');
  });

  test('member role PATCH validation and owner-protection rules', async () => {
    const owner = await registerUser();
    const manager = await registerUser();
    const member = await registerUser();
    const tenantId = await defaultTenantId(owner.token);

    const managerRole = await createRole(owner.token, tenantId, {
      name: 'PeopleOps',
      permissions: ['team:members:view', 'team:members:manage'],
      serverIds: ['*'],
    });
    await addMemberByEmail(owner.token, tenantId, manager.email, managerRole.id);
    await addMemberByEmail(owner.token, tenantId, member.email);

    // Validation: not a member -> 404, missing role -> 400, unknown custom role -> 404.
    let res = await api(owner.token, 'PATCH', `/tenants/${tenantId}/members/${randomUUID()}/role`, { role: 'user' });
    expect(res.status).toBe(404);
    expect(((await res.json()) as ErrorBody).error).toBe('Member not found');

    res = await api(owner.token, 'PATCH', `/tenants/${tenantId}/members/${member.userId}/role`, {});
    expect(res.status).toBe(400);
    expect(((await res.json()) as ErrorBody).error).toBe('Role is required');

    res = await api(owner.token, 'PATCH', `/tenants/${tenantId}/members/${member.userId}/role`, {
      role: `role:${randomUUID()}`,
    });
    expect(res.status).toBe(404);
    expect(((await res.json()) as ErrorBody).error).toBe('Custom role not found');

    // Owner cannot demote themselves.
    res = await api(owner.token, 'PATCH', `/tenants/${tenantId}/members/${owner.userId}/role`, { role: 'user' });
    expect(res.status).toBe(400);
    expect(((await res.json()) as ErrorBody).error).toBe('Owner cannot remove their own owner role');

    // Manager (team:members:manage via custom role) cannot touch owner assignments.
    res = await api(manager.token, 'PATCH', `/tenants/${tenantId}/members/${owner.userId}/role`, { role: 'user' });
    expect(res.status).toBe(403);
    expect(((await res.json()) as ErrorBody).error).toBe('Only owners can edit owner role assignments');

    res = await api(manager.token, 'PATCH', `/tenants/${tenantId}/members/${member.userId}/role`, { role: 'owner' });
    expect(res.status).toBe(403);
    expect(((await res.json()) as ErrorBody).error).toBe('Only owners can assign owner role');

    // But the manager CAN move an ordinary member between non-owner roles.
    res = await api(manager.token, 'PATCH', `/tenants/${tenantId}/members/${member.userId}/role`, {
      role: managerRole.id,
    });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { roleName: string }).roleName).toBe('PeopleOps');

    res = await api(manager.token, 'PATCH', `/tenants/${tenantId}/members/${member.userId}/role`, { role: 'user' });
    expect(res.status).toBe(403);
    expect(((await res.json()) as ErrorBody).error).toContain('permissions or scopes');
  });

  test('PATCH /tenants/:id/roles/:roleId with an empty body returns 400 "No updates supplied"', async () => {
    const owner = await registerUser();
    const tenantId = await defaultTenantId(owner.token);
    const role = await createRole(owner.token, tenantId, {
      name: 'Stable',
      permissions: ['team:logs:view'],
      serverIds: ['*'],
    });

    const res = await api(owner.token, 'PATCH', `/tenants/${tenantId}/roles/${role.id}`, {});
    expect(res.status).toBe(400);
    expect(((await res.json()) as ErrorBody).error).toBe('No updates supplied');

    // The role is untouched.
    const list = await api(owner.token, 'GET', `/tenants/${tenantId}/roles`);
    expect(list.status).toBe(200);
    const after = ((await list.json()) as { items: RoleApiBody[] }).items.find((r) => r.id === role.id);
    expect(after?.name).toBe('Stable');
    expect(parseJsonList(after?.permissions)).toEqual(['team:logs:view']);

    // A single supplied field still updates fine.
    const patched = await api(owner.token, 'PATCH', `/tenants/${tenantId}/roles/${role.id}`, { name: 'Renamed' });
    expect(patched.status).toBe(200);
    expect(((await patched.json()) as RoleApiBody).name).toBe('Renamed');
  });
});

// ---------------------------------------------------------------------------
// Ownership transfer
// ---------------------------------------------------------------------------

describe('tenant ownership transfer', () => {
  test('owner transfer swaps roles and panel email; old owner loses owner-only powers', async () => {
    const owner = await registerUser();
    const member = await registerUser();
    const tenantId = await defaultTenantId(owner.token);
    await addMemberByEmail(owner.token, tenantId, member.email);

    // Non-owner member cannot transfer.
    let res = await api(member.token, 'POST', `/tenants/${tenantId}/transfer`, { userId: member.userId });
    expect(res.status).toBe(403);

    res = await api(owner.token, 'POST', `/tenants/${tenantId}/transfer`, { userId: member.userId });
    expect(res.status).toBe(200);

    // Roles swapped in the member listing.
    const items = await listMembers(member.token, tenantId);
    const newOwnerRow = items.find((m) => m.userId === member.userId);
    const oldOwnerRow = items.find((m) => m.userId === owner.userId);
    expect(newOwnerRow?.role).toBe('owner');
    expect(newOwnerRow?.roleName).toBe('Owner');
    expect(oldOwnerRow?.role).toBe('user');
    expect(oldOwnerRow?.roleName).toBe('Member');

    // Tenant record points at the new owner.
    const tenants = await listTenants(member.token);
    const tenant = tenants.find((t) => t.id === tenantId);
    expect(tenant?.ownerUserId).toBe(member.userId);
    expect(tenant?.role).toBe('owner');

    // New owner has full access; old owner lost owner-only powers.
    const newAccess = await getAccess(member.token, tenantId);
    expect(newAccess.role).toBe('owner');
    expect(newAccess.permissions).toContain('team:members:manage');
    expect(newAccess.serverIds).toEqual(['*']);

    res = await api(owner.token, 'POST', `/tenants/${tenantId}/roles`, { name: 'Old Owner Role' });
    expect(res.status).toBe(403);
    res = await api(member.token, 'POST', `/tenants/${tenantId}/roles`, { name: 'New Owner Role' });
    expect(res.status).toBe(200);

    // The tenant's Pterodactyl account email was repointed at the new owner.
    const patched = panel.userPatches.find((p) => p.body['email'] === `${tenantId}.${member.email}`);
    expect(patched).toBeDefined();

    // The demoted owner can no longer transfer it back to themselves...
    res = await api(owner.token, 'POST', `/tenants/${tenantId}/transfer`, { userId: owner.userId });
    expect(res.status).toBe(403);
    // ...but the new owner can transfer it back.
    res = await api(member.token, 'POST', `/tenants/${tenantId}/transfer`, { userId: owner.userId });
    expect(res.status).toBe(200);
    expect((await listMembers(owner.token, tenantId)).find((m) => m.userId === owner.userId)?.role).toBe('owner');
  });

  test('transfer validation: requires userId, rejects self and non-members, owner-only', async () => {
    const owner = await registerUser();
    const manager = await registerUser();
    const outsider = await registerUser();
    const tenantId = await defaultTenantId(owner.token);

    const role = await createRole(owner.token, tenantId, {
      name: 'AlmostOwner',
      permissions: ['team:members:view', 'team:members:manage'],
      serverIds: ['*'],
    });
    await addMemberByEmail(owner.token, tenantId, manager.email, role.id);

    let res = await api(owner.token, 'POST', `/tenants/${tenantId}/transfer`, {});
    expect(res.status).toBe(400);
    expect(((await res.json()) as ErrorBody).error).toBe('userId is required');

    res = await api(owner.token, 'POST', `/tenants/${tenantId}/transfer`, { userId: owner.userId });
    expect(res.status).toBe(400);
    expect(((await res.json()) as ErrorBody).error).toBe('Already owner');

    res = await api(owner.token, 'POST', `/tenants/${tenantId}/transfer`, { userId: outsider.userId });
    expect(res.status).toBe(400);
    expect(((await res.json()) as ErrorBody).error).toBe('User must be a tenant member');

    // team:members:manage is NOT enough: transfer is owner-only.
    res = await api(manager.token, 'POST', `/tenants/${tenantId}/transfer`, { userId: manager.userId });
    expect(res.status).toBe(403);

    // Owner unchanged throughout.
    const items = await listMembers(owner.token, tenantId);
    expect(items.find((m) => m.userId === owner.userId)?.role).toBe('owner');
  });
});
