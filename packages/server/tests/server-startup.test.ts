import { beforeAll, afterAll, describe, expect, test } from 'bun:test';
import { makeTestApp } from './helpers';

const PTERO_BASE = 'https://control.altr.cc';
const originalFetch = globalThis.fetch;

type FakeEgg = {
  id: number;
  nestId: number;
  name: string;
  dockerImage: string;
  startup: string;
  environment: Record<string, string>;
  variables: Array<{
    id: number;
    key: string;
    name: string;
    description: string;
    defaultValue: string;
    viewable?: boolean;
  }>;
};

type FakeAllocation = {
  id: number;
  ip: string;
  ipAlias: string | null;
  port: number;
  notes: string | null;
  isPrimary: boolean;
};

type FakeActivity = {
  uuid: string;
  action: string;
  description: string;
  ip: string | null;
  occurredAt: string;
  metadata: Record<string, unknown> | null;
};

type FakeServer = {
  id: number;
  uuid: string;
  identifier: string;
  name: string;
  eggId: number;
  dockerImage: string;
  startup: string;
  environment: Record<string, string>;
  allocations: FakeAllocation[];
  activity: FakeActivity[];
};

function setupFakePtero() {
  const state: {
    eggs: FakeEgg[];
    servers: FakeServer[];
    nextServerId: number;
    nextAllocationId: number;
    nextActivityId: number;
    nextUserId: number;
  } = {
    eggs: [
      {
        id: 5,
        nestId: 1,
        name: 'Python',
        dockerImage: 'quay.io/test/python:latest',
        startup: 'python {{PY_SCRIPT}}',
        environment: {
          PY_SCRIPT: 'main.py',
          EXTRA_ENV: 'value',
          SECRET_ENV: 'hidden',
        },
        variables: [
          {
            id: 11,
            key: 'PY_SCRIPT',
            name: 'Python Script',
            description: 'Main script to run',
            defaultValue: 'main.py',
          },
          {
            id: 12,
            key: 'EXTRA_ENV',
            name: 'Extra Env',
            description: 'Extra environment variable',
            defaultValue: 'value',
          },
          {
            id: 13,
            key: 'SECRET_ENV',
            name: 'Secret Env',
            description: 'Should not be shown to end users',
            defaultValue: 'hidden',
            viewable: false,
          },
        ],
      },
    ],
    servers: [],
    nextServerId: 1,
    nextAllocationId: 1,
    nextActivityId: 1,
    nextUserId: 1,
  };

  const generateUuid = () => {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) {
      return crypto.randomUUID();
    }
    return `uuid-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  };

  const pushActivity = (server: FakeServer, partial: Partial<FakeActivity>) => {
    const record: FakeActivity = {
      uuid: generateUuid(),
      action: partial.action ?? 'activity.event',
      description: partial.description ?? '',
      ip: partial.ip ?? null,
      occurredAt: partial.occurredAt ?? new Date().toISOString(),
      metadata: partial.metadata ?? null,
    };
    server.activity.unshift(record);
  };

  const jsonResponse = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
    new Response(JSON.stringify(data), {
      status,
      headers: { 'Content-Type': 'application/json', ...headers },
    });

  const handleApplicationRequest = async (url: URL, method: string, bodyText: string | null) => {
    const path = url.pathname + (url.search || '');
    const pathname = url.pathname;

    if (method === 'GET' && pathname === '/api/application/nests') {
      return jsonResponse({
        data: state.eggs.reduce((acc, egg) => {
          if (!acc.find((nest: any) => nest.attributes.id === egg.nestId)) {
            acc.push({
              object: 'nest',
              attributes: { id: egg.nestId, name: 'Test Nest' },
            });
          }
          return acc;
        }, [] as any[]),
      });
    }

    const nestMatch = pathname.match(/\/api\/application\/nests\/(\d+)\/eggs/i);
    if (method === 'GET' && nestMatch) {
      const nestId = Number(nestMatch[1]);
      const eggs = state.eggs.filter((egg) => egg.nestId === nestId);
      return jsonResponse({
        data: eggs.map((egg) => ({
          object: 'egg',
          attributes: {
            id: egg.id,
            name: egg.name,
            docker_image: egg.dockerImage,
            startup: egg.startup,
            environment: egg.environment,
          },
          relationships: {
            variables: {
              data: egg.variables.map((variable) => ({
                object: 'egg_variable',
                attributes: {
                  id: variable.id,
                  env_variable: variable.key,
                  name: variable.name,
                  description: variable.description,
                  default_value: variable.defaultValue,
                  rules: '',
                  user_viewable: variable.viewable !== false,
                  user_editable: variable.viewable !== false,
                },
              })),
            },
          },
        })),
      });
    }

    if (method === 'GET' && pathname.startsWith('/api/application/servers?page=')) {
      return jsonResponse({
        data: state.servers.map((server) => ({
          object: 'server',
          attributes: {
            id: server.id,
            uuid: server.uuid,
            identifier: server.identifier,
            name: server.name,
          },
        })),
      });
    }

    const serverDetailsMatch = pathname.match(/\/api\/application\/servers\/(\d+)$/i);
    if (method === 'GET' && serverDetailsMatch) {
      const serverId = Number(serverDetailsMatch[1]);
      const includeParam = url.searchParams.get('include') ?? '';
      const includeParts = includeParam
        .split(',')
        .map((part) => part.trim().toLowerCase())
        .filter(Boolean);
      const includes = new Set(includeParts);
      const server =
        state.servers.find((s) => s.id === serverId) ??
        ({
          id: serverId,
          uuid: `missing-${serverId}`,
          identifier: `missing-${serverId}`,
          name: 'Missing',
          eggId: state.eggs[0]?.id ?? 5,
          dockerImage: state.eggs[0]?.dockerImage ?? 'quay.io/test/python:latest',
          startup: state.eggs[0]?.startup ?? 'python {{PY_SCRIPT}}',
          environment: state.eggs[0]?.environment ?? { PY_SCRIPT: 'main.py' },
        } as FakeServer);
      const egg = state.eggs.find((e) => e.id === server.eggId) ?? state.eggs[0];

      const relationships: Record<string, unknown> = {
        node: {
          attributes: {
            id: 1,
            name: 'Node-1',
            fqdn: 'node.local',
            scheme: 'https',
            public: true,
          },
        },
      };

      if (includes.has('egg') && egg) {
        relationships.egg = {
          data: {
            object: 'egg',
            id: egg.id,
            attributes: {
              id: egg.id,
              name: egg.name,
              docker_image: egg.dockerImage,
              docker_images: { Default: egg.dockerImage, 'Python 3.12': 'quay.io/test/python:3.12' },
              startup: egg.startup,
            },
          },
        };
      }

      if (includes.has('variables') && egg) {
        relationships.variables = {
          data: (egg.variables ?? []).map((variable) => ({
            object: 'egg_variable',
            attributes: {
              id: variable.id,
              env_variable: variable.key,
              name: variable.name,
              description: variable.description,
              default_value: variable.defaultValue,
              server_value: server.environment[variable.key] ?? variable.defaultValue,
              user_viewable: variable.viewable !== false,
              user_editable: variable.viewable !== false,
              rules: '',
            },
          })),
        };
      }

      return jsonResponse({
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
          sftp_details: {
            ip: '127.0.0.1',
            port: 2022,
            username: 'test',
          },
        },
        relationships,
      });
    }

    const startupPatchMatch = path.match(/\/api\/application\/servers\/(\d+)\/startup/i);
    if (method === 'PATCH' && startupPatchMatch) {
      const serverId = Number(startupPatchMatch[1]);
      const server = state.servers.find((s) => s.id === serverId);
      if (!server) {
        return jsonResponse({ error: 'Not found' }, 404);
      }
      const payload = bodyText ? JSON.parse(bodyText) : {};
      if (payload.startup != null) server.startup = String(payload.startup);
      if (payload.image != null) server.dockerImage = String(payload.image);
      if (payload.environment && typeof payload.environment === 'object') {
        server.environment = Object.entries(payload.environment as Record<string, unknown>).reduce<
          Record<string, string>
        >((acc, [key, value]) => {
          acc[String(key)] = value == null ? '' : String(value);
          return acc;
        }, {});
      }
      return jsonResponse({ ok: true });
    }

    if (method === 'POST' && pathname === '/api/application/servers') {
      const payload = bodyText ? JSON.parse(bodyText) : {};
      const id = state.nextServerId++;
      const newServer: FakeServer = {
        id,
        uuid: `uuid-${id}`,
        identifier: `ident${id}`,
        name: payload.name ?? `Server ${id}`,
        eggId: payload.egg ?? payload.eggId ?? state.eggs[0]?.id ?? 5,
        dockerImage: payload.docker_image ?? state.eggs[0]?.dockerImage ?? 'quay.io/test/python:latest',
        startup: payload.startup ?? state.eggs[0]?.startup ?? 'python {{PY_SCRIPT}}',
        environment: payload.environment
          ? Object.entries(payload.environment as Record<string, unknown>).reduce<Record<string, string>>(
              (acc, [key, value]) => {
                acc[String(key)] = value == null ? '' : String(value);
                return acc;
              },
              {},
            )
          : { ...state.eggs[0]?.environment },
        allocations: [
          {
            id: state.nextAllocationId++,
            ip: '192.168.1.10',
            ipAlias: 'node.local',
            port: 25565,
            notes: null,
            isPrimary: true,
          },
        ],
        activity: [],
      };
      state.servers.push(newServer);
      pushActivity(newServer, {
        action: 'server.created',
        description: `Server ${newServer.name} created`,
        ip: '192.168.1.10',
      });
      return jsonResponse({
        object: 'server',
        attributes: {
          id: newServer.id,
          uuid: newServer.uuid,
          identifier: newServer.identifier,
          name: newServer.name,
        },
      });
    }

    const clientAllocationsMatch = pathname.match(/\/api\/client\/servers\/([^/]+)\/network\/allocations$/i);
    if (clientAllocationsMatch) {
      const serverIdentifier = clientAllocationsMatch[1];
      const server = state.servers.find((s) => s.identifier === serverIdentifier);
      if (!server) return jsonResponse({ error: 'Server not found' }, 404);
      if (method === 'GET') {
        return jsonResponse({
          data: server.allocations.map((allocation) => ({
            object: 'allocation',
            attributes: {
              id: allocation.id,
              ip: allocation.ip,
              ip_alias: allocation.ipAlias,
              port: allocation.port,
              notes: allocation.notes,
              is_default: allocation.isPrimary,
              assigned: allocation.isPrimary,
            },
          })),
        });
      }
      if (method === 'POST') {
        const portBase = 30000;
        const newAllocation: FakeAllocation = {
          id: state.nextAllocationId++,
          ip: '192.168.1.10',
          ipAlias: 'node.local',
          port: portBase + server.allocations.length,
          notes: null,
          isPrimary: false,
        };
        server.allocations.push(newAllocation);
        pushActivity(server, {
          action: 'allocation.created',
          description: `Allocation ${newAllocation.ip}:${newAllocation.port} created`,
          ip: newAllocation.ip,
          metadata: { allocation: newAllocation.id, port: newAllocation.port, ip: newAllocation.ip },
        });
        return jsonResponse(
          {
            object: 'allocation',
            attributes: {
              id: newAllocation.id,
              ip: newAllocation.ip,
              ip_alias: newAllocation.ipAlias,
              port: newAllocation.port,
              notes: newAllocation.notes,
              is_default: newAllocation.isPrimary,
            },
          },
          201,
        );
      }
    }

    const clientPrimaryMatch = pathname.match(/\/api\/client\/servers\/(.+?)\/network\/allocations\/(\d+)\/primary$/i);
    if (clientPrimaryMatch) {
      const serverIdentifier = clientPrimaryMatch[1];
      const allocationId = Number(clientPrimaryMatch[2]);
      const server = state.servers.find((s) => s.identifier === serverIdentifier);
      if (!server) return jsonResponse({ error: 'Server not found' }, 404);
      const allocation = server.allocations.find((a) => a.id === allocationId);
      if (!allocation) return jsonResponse({ error: 'Allocation not found' }, 404);
      server.allocations.forEach((a) => {
        a.isPrimary = a.id === allocationId;
      });
      pushActivity(server, {
        action: 'allocation.primary_set',
        description: `Primary allocation set to ${allocation.ip}:${allocation.port}`,
        ip: allocation.ip,
        metadata: { allocation: allocation.id, port: allocation.port, ip: allocation.ip },
      });
      return new Response(null, { status: 204 });
    }

    const clientAllocationDeleteMatch = pathname.match(/\/api\/client\/servers\/(.+?)\/network\/allocations\/(\d+)$/i);
    if (clientAllocationDeleteMatch) {
      const serverIdentifier = clientAllocationDeleteMatch[1];
      const allocationId = Number(clientAllocationDeleteMatch[2]);
      const server = state.servers.find((s) => s.identifier === serverIdentifier);
      if (!server) return jsonResponse({ error: 'Server not found' }, 404);
      const allocationIndex = server.allocations.findIndex((a) => a.id === allocationId);
      if (allocationIndex === -1) return jsonResponse({ error: 'Allocation not found' }, 404);
      const allocation = server.allocations[allocationIndex];
      if (allocation.isPrimary) {
        return jsonResponse({ error: 'Cannot delete primary allocation' }, 409);
      }
      server.allocations.splice(allocationIndex, 1);
      pushActivity(server, {
        action: 'allocation.deleted',
        description: `Allocation ${allocation.ip}:${allocation.port} deleted`,
        ip: allocation.ip,
        metadata: { allocation: allocation.id, port: allocation.port, ip: allocation.ip },
      });
      return new Response(null, { status: 204 });
    }

    const clientActivityMatch = pathname.match(/\/api\/client\/servers\/(.+?)\/activity$/i);
    if (clientActivityMatch) {
      const serverIdentifier = clientActivityMatch[1];
      const server = state.servers.find((s) => s.identifier === serverIdentifier);
      if (!server) return jsonResponse({ error: 'Server not found' }, 404);
      return jsonResponse({
        data: server.activity.map((record) => ({
          object: 'activity',
          attributes: {
            uuid: record.uuid,
            event: record.action,
            description: record.description,
            ip: record.ip,
            timestamp: record.occurredAt,
            metadata: record.metadata,
            properties: record.metadata,
          },
        })),
      });
    }

    // Application API: user management (registration + tenant lifecycle)
    if (method === 'POST' && pathname === '/api/application/users') {
      return jsonResponse({ object: 'user', attributes: { id: state.nextUserId++ } }, 201);
    }
    if (method === 'DELETE' && pathname.match(/\/api\/application\/users\/(\d+)$/i)) {
      return new Response(null, { status: 204 });
    }

    return jsonResponse({ error: 'Unhandled Pterodactyl path', path }, 501);
  };

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : input instanceof Request
            ? input.url
            : String(input);

    if (url.startsWith(PTERO_BASE)) {
      const requestUrl = new URL(url);
      const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
      const bodyText =
        init?.body != null
          ? typeof init.body === 'string'
            ? init.body
            : init.body instanceof URLSearchParams
              ? init.body.toString()
              : typeof init.body === 'object'
                ? JSON.stringify(init.body)
                : String(init.body)
          : input instanceof Request
            ? await input.clone().text()
            : null;
      return handleApplicationRequest(requestUrl, method.toUpperCase(), bodyText);
    }

    return originalFetch(input, init);
  }) as typeof fetch;

  return state;
}

let database: Awaited<ReturnType<typeof makeTestApp>>['db']['client'];
let fetcher: (request: Request) => Promise<Response>;
let fakeState: ReturnType<typeof setupFakePtero>;

beforeAll(async () => {
  fakeState = setupFakePtero();
  // Hermetic: point the app at the faked panel and provide the fake location,
  // so this suite runs without a real Pterodactyl instance.
  const { app, db } = await makeTestApp({
    pterodactyl: { url: PTERO_BASE, apiKey: 'test-app-key', clientKey: 'test-client-key' },
    locations: [{ id: 1, slug: 'gb-wankers-cavern', name: 'Fake Location' }],
  });
  database = db.client;
  fetcher = (request: Request) => Promise.resolve(app.fetch(request));
});

afterAll(() => {
  globalThis.fetch = originalFetch;
});

async function registerUser() {
  const email = `user_${Math.random().toString(36).slice(2)}@test.com`;
  const username = `user_${Math.random().toString(36).slice(2, 8)}`;
  const password = 'P@ssw0rd123';
  const res = await fetcher(
    new Request('http://test/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, username, password }),
    }),
  );
  expect(res.status).toBe(201);
  const json = await res.json();
  return { token: json.token as string };
}

async function getDefaultTenant(token: string) {
  const res = await fetcher(
    new Request('http://test/tenants', {
      headers: { Authorization: `Bearer ${token}` },
    }),
  );
  expect(res.status).toBe(200);
  const json = await res.json();
  const tenant = json.items?.[0];
  expect(tenant?.id).toBeTruthy();
  return tenant.id as string;
}

describe('Server Startup API', () => {
  test('fetch and update startup configuration', async () => {
    const { token } = await registerUser();
    const tenantId = await getDefaultTenant(token);

    const createRes = await fetcher(
      new Request(`http://test/tenants/${tenantId}/servers`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          name: 'Startup Spec',
          eggId: fakeState.eggs[0].id,
          memoryMb: 512,
          diskMb: 512,
          cpuPercent: 100,
          location: 'gb-wankers-cavern',
        }),
      }),
    );
    expect(createRes.status).toBe(200);
    const created = await createRes.json();
    const serverId = created.id as string;
    const pteroServerId = Number(created.pteroServerId);
    expect(serverId).toBeTruthy();
    expect(Number.isFinite(pteroServerId)).toBe(true);

    const loadRes = await fetcher(
      new Request(`http://test/tenants/${tenantId}/servers/${serverId}/startup`, {
        headers: { Authorization: `Bearer ${token}` },
      }),
    );
    expect(loadRes.status).toBe(200);
    const startupJson = await loadRes.json();
    expect(startupJson.startup).toBeDefined();
    expect(startupJson.dockerImage).toBe(fakeState.eggs[0].dockerImage);
    expect(startupJson.dockerImages).toEqual({
      Default: fakeState.eggs[0].dockerImage,
      'Python 3.12': 'quay.io/test/python:3.12',
    });
    expect(Array.isArray(startupJson.variables)).toBe(true);
    expect(startupJson.variables.length).toBeGreaterThan(0);
    const pyScriptVar = startupJson.variables.find((v: any) => v.key === 'PY_SCRIPT');
    expect(pyScriptVar?.value).toBe('main.py');
    const hiddenVar = startupJson.variables.find((v: any) => v.key === 'SECRET_ENV');
    expect(hiddenVar).toBeUndefined();

    const updateRes = await fetcher(
      new Request(`http://test/tenants/${tenantId}/servers/${serverId}/startup`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          startup: 'python app.py',
          dockerImage: 'quay.io/test/python:3.12',
          variables: [
            { key: 'PY_SCRIPT', value: 'app.py' },
            { key: 'EXTRA_ENV', value: 'custom' },
          ],
        }),
      }),
    );
    expect(updateRes.status).toBe(200);
    const updatedJson = await updateRes.json();
    expect(updatedJson.startup).toBe('python app.py');
    expect(updatedJson.dockerImage).toBe('quay.io/test/python:3.12');
    expect(updatedJson.dockerImages['Python 3.12']).toBe('quay.io/test/python:3.12');
    const updatedVar = updatedJson.variables.find((v: any) => v.key === 'PY_SCRIPT');
    expect(updatedVar?.value).toBe('app.py');
    const extraVar = updatedJson.variables.find((v: any) => v.key === 'EXTRA_ENV');
    expect(extraVar?.value).toBe('custom');

    const serverState = fakeState.servers.find((s) => s.id === pteroServerId);
    expect(serverState?.startup).toBe('python app.py');
    expect(serverState?.dockerImage).toBe('quay.io/test/python:3.12');
    expect(serverState?.environment['PY_SCRIPT']).toBe('app.py');
    expect(serverState?.environment['SECRET_ENV']).toBe('hidden');
  });

  test('network allocations list, create, and set primary', async () => {
    const { token } = await registerUser();
    const tenantId = await getDefaultTenant(token);

    const createRes = await fetcher(
      new Request(`http://test/tenants/${tenantId}/servers`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          name: 'Network Test',
          eggId: fakeState.eggs[0].id,
          memoryMb: 512,
          diskMb: 512,
          cpuPercent: 100,
          location: 'gb-wankers-cavern',
        }),
      }),
    );
    expect(createRes.status).toBe(200);
    const created = await createRes.json();
    const serverId = created.id as string;
    const pteroServerId = Number(created.pteroServerId);
    expect(Number.isFinite(pteroServerId)).toBe(true);

    const listRes = await fetcher(
      new Request(`http://test/tenants/${tenantId}/servers/${serverId}/network/allocations`, {
        headers: { Authorization: `Bearer ${token}` },
      }),
    );
    expect(listRes.status).toBe(200);
    const listJson = await listRes.json();
    expect(Array.isArray(listJson.items)).toBe(true);
    expect(listJson.items.length).toBe(1);
    const primaryAllocation = listJson.items[0];
    expect(primaryAllocation.isPrimary).toBe(true);

    await database`UPDATE servers SET extraAllocationSlots = 1 WHERE id = ${serverId}`;
    const createAllocRes = await fetcher(
      new Request(`http://test/tenants/${tenantId}/servers/${serverId}/network/allocations`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
        },
      }),
    );
    expect(createAllocRes.status).toBe(201);
    const createAllocJson = await createAllocRes.json();
    expect(Array.isArray(createAllocJson.items)).toBe(true);
    expect(createAllocJson.items.length).toBe(2);
    const newAllocation = createAllocJson.items.find((item: any) => item.id !== primaryAllocation.id);
    expect(newAllocation).toBeDefined();
    expect(newAllocation.isPrimary).toBe(false);

    const setPrimaryRes = await fetcher(
      new Request(
        `http://test/tenants/${tenantId}/servers/${serverId}/network/allocations/${newAllocation.id}/primary`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
      ),
    );
    expect(setPrimaryRes.status).toBe(200);
    const setPrimaryJson = await setPrimaryRes.json();
    expect(Array.isArray(setPrimaryJson.items)).toBe(true);
    const updatedPrimary = setPrimaryJson.items.find((item: any) => item.id === newAllocation.id);
    const oldPrimary = setPrimaryJson.items.find((item: any) => item.id === primaryAllocation.id);
    expect(updatedPrimary?.isPrimary).toBe(true);
    expect(oldPrimary?.isPrimary).toBe(false);
    expect(oldPrimary).toBeDefined();
    const oldPrimaryId = oldPrimary.id as number;

    const deleteRes = await fetcher(
      new Request(`http://test/tenants/${tenantId}/servers/${serverId}/network/allocations/${oldPrimaryId}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${token}`,
        },
      }),
    );
    expect(deleteRes.status).toBe(200);
    const deleteJson = await deleteRes.json();
    expect(Array.isArray(deleteJson.items)).toBe(true);
    expect(deleteJson.items.length).toBe(1);
    expect(deleteJson.items[0].id).toBe(updatedPrimary.id);
    expect(deleteJson.items[0].isPrimary).toBe(true);
  });

  test('server activity endpoint returns logs', async () => {
    const { token } = await registerUser();
    const tenantId = await getDefaultTenant(token);

    const createRes = await fetcher(
      new Request(`http://test/tenants/${tenantId}/servers`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          name: 'Activity Test',
          eggId: fakeState.eggs[0].id,
          memoryMb: 512,
          diskMb: 512,
          cpuPercent: 100,
          location: 'gb-wankers-cavern',
        }),
      }),
    );
    expect(createRes.status).toBe(200);
    const created = await createRes.json();
    const serverId = created.id as string;

    await database`UPDATE servers SET extraAllocationSlots = 1 WHERE id = ${serverId}`;
    const createAllocRes = await fetcher(
      new Request(`http://test/tenants/${tenantId}/servers/${serverId}/network/allocations`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
        },
      }),
    );
    expect(createAllocRes.status).toBe(201);

    const activityRes = await fetcher(
      new Request(`http://test/tenants/${tenantId}/servers/${serverId}/activity`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      }),
    );
    expect(activityRes.status).toBe(200);
    const activityJson = await activityRes.json();
    expect(Array.isArray(activityJson.items)).toBe(true);
    expect(activityJson.items.length).toBeGreaterThan(0);
    const latest = activityJson.items[0];
    expect(latest?.action).toBeDefined();
    expect(latest?.occurredAt).toBeDefined();
    expect(latest?.ip).toBeNull();
    const withContext = activityJson.items.find(
      (item: any) => item.context && Object.keys(item.context || {}).length > 0,
    );
    expect(withContext).toBeDefined();
    expect(withContext.context.port).toBeDefined();
  });
});
