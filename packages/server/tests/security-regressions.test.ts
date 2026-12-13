import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { makeTestApp, grantTestAdmin } from './helpers';

let fixture: Awaited<ReturnType<typeof makeTestApp>>;
beforeEach(async () => {
  fixture = await makeTestApp({ jobs: { enabled: false } });
});
afterEach(async () => {
  await fixture.dispose();
});
function request(path: string, token: string, method = 'GET', body?: unknown, extra?: Record<string, string>) {
  return fixture.app.request('/api/' + path, {
    method,
    headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json', ...extra },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
async function register() {
  const username = 'user_' + crypto.randomUUID().slice(0, 8);
  const response = await request('auth/register', '', 'POST', {
    username,
    email: username + '@test.com',
    password: 'TestPassword123!',
  });
  expect(response.status).toBe(201);
  const auth = (await response.json()) as { token: string; userId: string };
  const [tenant] = await fixture.db.client`SELECT id FROM tenants WHERE ownerUserId = ${auth.userId}`;
  return { ...auth, tenantId: String(tenant.id), username };
}
async function restricted(
  owner: Awaited<ReturnType<typeof register>>,
  member: Awaited<ReturnType<typeof register>>,
  permissions: string[] = [],
  serverIds: string[] = [],
) {
  const id = crypto.randomUUID();
  const { client } = fixture.db;
  await client`INSERT INTO tenant_roles ${client([{ id, tenantId: owner.tenantId, name: id, permissions: JSON.stringify(permissions), serverIds: JSON.stringify(serverIds) }])}`;
  await client`INSERT INTO tenant_members ${client([{ tenantId: owner.tenantId, userId: member.userId, role: 'role:' + id }])}`;
}
async function server(tenantId: string) {
  const id = crypto.randomUUID();
  const { client } = fixture.db;
  await client`INSERT INTO servers ${client([
    {
      id,
      tenantId,
      pteroServerId: 1,
      pteroIdentifier: id,
      name: 'Private',
      eggId: 42,
      dockerImage: 'test',
      memoryMb: 512,
      diskMb: 512,
      cpuPercent: 100,
      locationId: 1,
    },
  ])}`;
  return id;
}
async function subscribe(token: string, tenantId: string, serverIds: string[] = []) {
  const params = new URLSearchParams({ tenants: tenantId, servers: serverIds.join(',') });
  const response = await request('core/updates/subscribe?' + params, token);
  expect(response.status).toBe(200);
  const reader = response.body!.getReader();
  await reader.read();
  return reader;
}

describe('authorization and tenant isolation regressions', () => {
  test('a member without financial permissions cannot enable transfers or spend the team wallet', async () => {
    const owner = await register();
    const member = await register();
    await restricted(owner, member);
    await fixture.db.client`UPDATE tenants SET creditsCents = 10000 WHERE id = ${owner.tenantId}`;
    expect((await request(`tenants/${owner.tenantId}/wallet`, member.token)).status).toBe(403);
    expect(
      (await request(`tenants/${owner.tenantId}/wallet/settings`, member.token, 'PATCH', { paymentsEnabled: true }))
        .status,
    ).toBe(403);
    expect(
      (
        await request(`tenants/${owner.tenantId}/wallet/transfer`, member.token, 'POST', {
          to: member.username,
          amountCents: 1000,
        })
      ).status,
    ).toBe(403);
    expect(
      Number((await fixture.db.client`SELECT creditsCents FROM tenants WHERE id = ${owner.tenantId}`)[0].creditsCents),
    ).toBe(10000);
  });
  test('a user cannot self-assign a higher resource package or bypass body validation', async () => {
    const user = await register();
    expect((await request('tenants', user.token, 'POST', { name: 'Free premium', packageId: 'pro' })).status).toBe(403);
    expect((await request('tenants', user.token, 'POST', [])).status).toBe(400);
    expect(await fixture.db.client`SELECT id FROM tenants WHERE ownerUserId = ${user.userId}`).toHaveLength(1);
  });
  test('a missing custom role fails closed', async () => {
    const owner = await register();
    const member = await register();
    await fixture.db
      .client`INSERT INTO tenant_members ${fixture.db.client([{ tenantId: owner.tenantId, userId: member.userId, role: 'role:deleted' }])}`;
    expect((await request(`tenants/${owner.tenantId}/servers`, member.token)).status).toBe(403);
    expect((await request(`tenants/${owner.tenantId}/wallet`, member.token)).status).toBe(403);
  });
  test('live updates apply current permissions and stop private output after membership removal', async () => {
    const owner = await register();
    const member = await register();
    const id = await server(owner.tenantId);
    await restricted(owner, member, ['servers:console'], [id]);
    fixture.services.consoleRelay.attach = async () => {};
    const reader = await subscribe(member.token, owner.tenantId, [id]);
    const broadcaster = fixture.services.sseBroadcaster;
    broadcaster.broadcast({
      type: 'console_output',
      tenantId: owner.tenantId,
      data: { serverId: id, line: 'allowed' },
    });
    expect(new TextDecoder().decode((await reader.read()).value)).toContain('allowed');
    await request(`tenants/${owner.tenantId}/members/${member.userId}`, owner.token, 'DELETE');
    broadcaster.broadcast({
      type: 'console_output',
      tenantId: owner.tenantId,
      data: { serverId: id, line: 'private after removal' },
    });
    broadcaster.broadcast({ type: 'afk_stats', data: { marker: 'public aggregate' } });
    const next = new TextDecoder().decode((await reader.read()).value);
    expect(next).toContain('public aggregate');
    expect(next).not.toContain('private after removal');
    await reader.cancel();
  });
  test('a tenant member cannot read a server outside their console scope through SSE', async () => {
    const owner = await register();
    const member = await register();
    const allowed = await server(owner.tenantId);
    const privateServer = await server(owner.tenantId);
    await restricted(owner, member, ['servers:console'], [allowed]);
    fixture.services.consoleRelay.attach = async () => {};
    const reader = await subscribe(member.token, owner.tenantId, [allowed, privateServer]);
    fixture.services.sseBroadcaster.broadcast({
      type: 'console_output',
      tenantId: owner.tenantId,
      data: { serverId: privateServer, line: 'secret' },
    });
    fixture.services.sseBroadcaster.broadcast({
      type: 'console_output',
      tenantId: owner.tenantId,
      data: { serverId: allowed, line: 'authorized output' },
    });
    expect(new TextDecoder().decode((await reader.read()).value)).toContain('authorized output');
    fixture.services.sseBroadcaster.broadcast({ type: 'afk_stats', data: { marker: 'safe' } });
    expect(new TextDecoder().decode((await reader.read()).value)).toContain('safe');
    await reader.cancel();
  });
  test('a stream receives only the requested servers even when its owner can access other servers', async () => {
    const owner = await register();
    const requested = await server(owner.tenantId);
    const other = await server(owner.tenantId);
    fixture.services.consoleRelay.attach = async () => {};
    const reader = await subscribe(owner.token, owner.tenantId, [requested]);
    fixture.services.sseBroadcaster.broadcast({
      type: 'console_output',
      tenantId: owner.tenantId,
      data: { serverId: other, line: 'unrequested output' },
    });
    fixture.services.sseBroadcaster.broadcast({
      type: 'console_output',
      tenantId: owner.tenantId,
      data: { serverId: requested, line: 'requested output' },
    });
    const delivered = new TextDecoder().decode((await reader.read()).value);
    expect(delivered).toContain('requested output');
    expect(delivered).not.toContain('unrequested output');
    await reader.cancel();
  });
  test('ban and database session revocation apply to controls and event subscriptions', async () => {
    const owner = await register();
    const id = await server(owner.tenantId);
    let calls = 0;
    fixture.services.ptero.sendPowerSignal = async () => {
      calls++;
    };
    await fixture.db.client`UPDATE users SET banned = TRUE WHERE id = ${owner.userId}`;
    await fixture.db.client`DELETE FROM user_sessions WHERE userId = ${owner.userId}`;
    expect(
      (
        await request(`core/control/servers/${id}/power`, owner.token, 'POST', {
          tenantId: owner.tenantId,
          signal: 'stop',
        })
      ).status,
    ).toBe(401);
    expect((await request('core/updates/subscribe', owner.token)).status).toBe(401);
    expect(calls).toBe(0);
  });
  test('a repeated control request key sends a power action only once', async () => {
    const owner = await register();
    const id = await server(owner.tenantId);
    let calls = 0;
    fixture.services.ptero.sendPowerSignal = async () => {
      calls++;
    };
    const body = { tenantId: owner.tenantId, signal: 'restart' };
    const headers = { 'idempotency-key': 'same-button-press' };
    expect((await request(`core/control/servers/${id}/power`, owner.token, 'POST', body, headers)).status).toBe(200);
    expect((await request(`core/control/servers/${id}/power`, owner.token, 'POST', body, headers)).status).toBe(200);
    expect(calls).toBe(1);
    expect(
      (await request(`core/control/servers/${id}/power`, owner.token, 'POST', { ...body, signal: 'stop' }, headers))
        .status,
    ).toBe(409);
  });
  test('staff can review a false-positive lock without changing the balance or bypassing a ban', async () => {
    const admin = await register();
    await grantTestAdmin(fixture, admin.userId);
    const user = await register();
    await fixture.db
      .client`UPDATE users SET economyLocked = TRUE, economyLockReason = 'Unusual inflow in 15m' WHERE id = ${user.userId}`;
    expect(
      (
        await request(`admin/users/${user.userId}/economy/unlock`, user.token, 'POST', {
          reason: 'unauthorized review',
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await request(`admin/users/${user.userId}/economy/unlock`, admin.token, 'POST', {
          reason: 'Reviewed staff compensation',
        })
      ).status,
    ).toBe(200);
    const [row] = await fixture.db.client`SELECT economyLocked, banned FROM users WHERE id = ${user.userId}`;
    expect(Number(row.economyLocked)).toBe(0);
    expect(Number(row.banned)).toBe(0);
    expect(
      await fixture.db.client`SELECT * FROM audit_logs WHERE userId = ${admin.userId} AND action = 'account:update'`,
    ).toHaveLength(1);
  });
});

describe('identity, session, and delegation boundaries', () => {
  test.each(['email', 'username'])(
    'concurrent registrations cannot reserve the same normalized %s twice',
    async (kind) => {
      const first = { username: 'CaseSensitive', email: 'a.mir+one@gmail.com', password: 'TestPassword123!' };
      const second =
        kind === 'email'
          ? { ...first, username: 'DifferentUser', email: 'amir+two@gmail.com' }
          : { ...first, username: 'CASESENSITIVE', email: 'another@test.com' };
      const responses = await Promise.all([first, second].map((body) => request('auth/register', '', 'POST', body)));
      expect(responses.map((r) => r.status).toSorted((a, b) => a - b)).toEqual([201, 409]);
      const users = await fixture.db.client`SELECT isAdmin FROM users`;
      expect(users).toHaveLength(1);
      expect(Number(users[0].isAdmin)).toBe(1);
      expect(await fixture.db.client`SELECT id FROM auth_identity_keys`).toHaveLength(3);
    },
  );
  test('socket peer addresses survive API forwarding and spoofed headers cannot replace them', async () => {
    for (const prefix of ['/auth', '/api/auth']) {
      const username = 'ip_' + crypto.randomUUID().slice(0, 8);
      const response = await fixture.app.fetch(
        new Request('http://localhost' + prefix + '/register', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-forwarded-for': '198.51.100.2',
            'cf-connecting-ip': '198.51.100.3',
          },
          body: JSON.stringify({ username, email: username + '@test.com', password: 'TestPassword123!' }),
        }),
        { remoteAddress: '203.0.113.10' },
      );
      expect(response.status).toBe(201);
      const { userId } = (await response.json()) as { userId: string };
      expect((await fixture.db.client`SELECT ip FROM user_sessions WHERE userId = ${userId}`)[0].ip).toBe(
        '203.0.113.10',
      );
    }
  });
  test('a password change revokes other cached sessions immediately and preserves the current session', async () => {
    const user = await register();
    const login = await request('auth/login', '', 'POST', { identifier: user.username, password: 'TestPassword123!' });
    const second = (await login.json()) as { token: string };
    expect(
      (
        await request('auth/account/password', user.token, 'POST', {
          currentPassword: 'TestPassword123!',
          newPassword: 'NewPassword123!',
        })
      ).status,
    ).toBe(200);
    expect((await request('auth/me', second.token)).status).toBe(401);
    expect((await request('auth/me', user.token)).status).toBe(200);
  });
  test('a member manager cannot grant themselves or another member more permissions or wider scopes', async () => {
    const owner = await register();
    const manager = await register();
    const target = await register();
    await restricted(owner, manager, ['team:members:manage'], ['one-server']);
    const roleId = crypto.randomUUID();
    await fixture.db.client`INSERT INTO tenant_roles ${fixture.db.client([
      {
        id: roleId,
        tenantId: owner.tenantId,
        name: 'Treasury',
        permissions: JSON.stringify(['wallet:transfer', 'team:members:manage']),
        serverIds: JSON.stringify(['*']),
      },
    ])}`;
    const url = `tenants/${owner.tenantId}`;
    expect(
      (await request(`${url}/members/${manager.userId}/role`, manager.token, 'PATCH', { role: 'role:' + roleId }))
        .status,
    ).toBe(403);
    expect(
      (await request(`${url}/members`, manager.token, 'POST', { userId: target.userId, role: 'role:' + roleId }))
        .status,
    ).toBe(403);
    expect(
      (
        await request(`${url}/members/by-email`, manager.token, 'POST', {
          email: target.username + '@test.com',
          role: 'role:' + roleId,
        })
      ).status,
    ).toBe(403);
    expect(
      (await request(`${url}/members`, owner.token, 'POST', { userId: target.userId, role: 'role:' + roleId })).status,
    ).toBe(200);
    expect((await request(`${url}/roles/${roleId}`, owner.token, 'DELETE')).status).toBe(200);
    expect((await request(`${url}/wallet`, target.token)).status).toBe(403);
  });
});

test('Minecraft commands normalize Caps Lock verbs once while preserving the argument case', async () => {
  const owner = await register();
  const id = await server(owner.tenantId);
  await fixture.db
    .client`INSERT INTO eggs ${fixture.db.client([{ id: crypto.randomUUID(), eggId: 42, nestId: 1, name: 'Paper Minecraft', dockerImage: 'test', startup: 'java -jar server.jar' }])}`;
  const commands: string[] = [];
  fixture.services.ptero.sendCommand = async (_identifier, command) => {
    commands.push(command);
  };
  const url = `core/control/servers/${id}/command`;
  const body = { tenantId: owner.tenantId, command: 'SAY Hello PlayerName' };
  const key = { 'idempotency-key': 'caps-lock' };
  expect((await request(url, owner.token, 'POST', body, key)).status).toBe(200);
  expect((await request(url, owner.token, 'POST', body, key)).status).toBe(200);
  expect(commands).toEqual(['say Hello PlayerName']);
  await fixture.db.client`UPDATE eggs SET name = 'Node.js' WHERE eggId = 42`;
  expect((await request(url, owner.token, 'POST', body)).status).toBe(200);
  expect(commands[1]).toBe('SAY Hello PlayerName');
});
test('oversized authentication bodies are rejected before hashing or creating an account', async () => {
  expect(
    (
      await request('auth/register', '', 'POST', {
        email: 'size@test.com',
        username: 'size',
        password: 'x'.repeat(17000),
      })
    ).status,
  ).toBe(413);
  expect(await fixture.db.client`SELECT id FROM users`).toHaveLength(0);
});

test('node tokens and manual detach controls cannot bypass application permissions or disconnect another viewer', async () => {
  const owner = await register();
  const id = await server(owner.tenantId);
  let credentials = 0;
  let detached = 0;
  fixture.services.ptero.getWebSocketCredentials = async () => {
    credentials++;
    return { token: 'private-node-token', socket: 'wss://node.invalid' };
  };
  fixture.services.consoleRelay.detach = async () => {
    detached++;
  };
  const response = await request(`tenants/${owner.tenantId}/servers/${id}/websocket`, owner.token);
  expect(response.status).toBe(410);
  expect(await response.text()).not.toContain('private-node-token');
  expect(
    (await request(`core/control/servers/${id}/detach?tenantId=${owner.tenantId}`, owner.token, 'POST')).status,
  ).toBe(410);
  expect(credentials).toBe(0);
  expect(detached).toBe(0);
});
test('a stream owns its console reference and releases it after disconnect even while credentials are pending', async () => {
  const owner = await register();
  const id = await server(owner.tenantId);
  let release!: () => void;
  let attached = 0;
  let detached = 0;
  fixture.services.consoleRelay.attach = async (tenantId, serverId) => {
    expect([tenantId, serverId]).toEqual([owner.tenantId, id]);
    attached++;
    await new Promise<void>((resolve) => {
      release = resolve;
    });
  };
  fixture.services.consoleRelay.detach = async () => {
    detached++;
  };
  const response = await request(`core/updates/subscribe?tenants=${owner.tenantId}&servers=${id}`, owner.token);
  const reader = response.body!.getReader();
  await reader.read();
  for (let attempt = 0; attempt < 1000; attempt++) {
    if (attached) break;
    await Bun.sleep(1);
  }
  expect(attached).toBe(1);
  await reader.cancel();
  expect(detached).toBe(0);
  release();
  for (let attempt = 0; attempt < 1000; attempt++) {
    if (detached) break;
    await Bun.sleep(1);
  }
  expect(detached).toBe(1);
});

test('last server action records the actual actor, skips reads and failed actions, and deduplicates retries', async () => {
  const owner = await register();
  const member = await register();
  const id = await server(owner.tenantId);
  await restricted(owner, member, ['servers:view', 'servers:power'], [id]);
  fixture.services.ptero.sendPowerSignal = async () => {};
  const list = async () => (await (await request(`tenants/${owner.tenantId}/servers`, owner.token)).json()).items;
  expect((await list())[0].lastActivity).toBeNull();
  const path = `core/control/servers/${id}/power`;
  const body = { tenantId: owner.tenantId, signal: 'restart' };
  const headers = { 'idempotency-key': 'real-last-action' };
  expect((await request(path, member.token, 'POST', body, headers)).status).toBe(200);
  expect((await request(path, member.token, 'POST', body, headers)).status).toBe(200);
  const activity = (await list())[0].lastActivity;
  expect(activity.action).toBe('server:power:restart');
  expect(activity.actor.id).toBe(member.userId);
  expect(activity.actor.username).toBe(member.username);
  await request(path, owner.token, 'POST', { tenantId: owner.tenantId, signal: 'invalid' });
  expect((await list())[0].lastActivity).toEqual(activity);
  const rows = await fixture.db.client`SELECT * FROM server_activity WHERE serverId = ${id}`;
  expect(rows).toHaveLength(1);
  const other = await register();
  expect((await request(`tenants/${owner.tenantId}/servers`, other.token)).status).toBe(403);
  const [audit] = await fixture.db
    .client`SELECT metadata FROM audit_logs WHERE tenantId = ${owner.tenantId} AND action = 'server:action'`;
  expect(JSON.parse(String(audit.metadata))).toEqual({ serverId: id, action: 'server:power:restart' });
});
