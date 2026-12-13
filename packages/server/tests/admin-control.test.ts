import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { grantTestAdmin, makeTestApp, startFakePanel } from './helpers';

let fixture: Awaited<ReturnType<typeof makeTestApp>>;
let panel: ReturnType<typeof startFakePanel>;
beforeEach(async () => {
  panel = startFakePanel();
  fixture = await makeTestApp({ pterodactyl: panel.pterodactyl, jobs: { enabled: false } });
});
afterEach(async () => {
  await fixture.dispose();
  panel.stop();
});
function request(path: string, token = '', body?: unknown, key?: string) {
  return fixture.app.request('/api/admin/' + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
      ...(key ? { 'idempotency-key': key } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
async function register() {
  const username = 'test_' + crypto.randomUUID().slice(0, 8);
  const res = await fixture.app.request('/api/auth/register', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username, email: username + '@example.com', password: 'TestPassword123!' }),
  });
  expect(res.status).toBe(201);
  const auth = (await res.json()) as { token: string; userId: string };
  const [team] = await fixture.db.client`SELECT id, creditsCents FROM tenants WHERE ownerUserId=${auth.userId}`;
  return { ...auth, teamId: String(team.id), balance: Number(team.creditsCents) };
}
async function staff() {
  const u = await register();
  const account = await grantTestAdmin(fixture, u.userId, panel);
  return { ...u, account };
}
const reason = 'Reviewed by staff for support';

describe('admin authority and account controls', () => {
  test('password reset requires fresh staff authority and the actor password, and revokes sessions without exposing secrets', async () => {
    const admin = await staff();
    const user = await register();
    const secret = 'NewSupportPassword123!';
    const body = { password: secret, confirmation: secret, currentPassword: 'TestPassword123!', reason };
    expect((await request(`directory/users/${user.userId}/password`, user.token, body)).status).toBe(403);
    expect(
      (await request(`directory/users/${user.userId}/password`, admin.token, { ...body, currentPassword: 'incorrect' }))
        .status,
    ).toBe(403);
    expect(
      (await request(`directory/users/${user.userId}/password`, admin.token, { ...body, confirmation: 'different' }))
        .status,
    ).toBe(400);
    expect((await request(`directory/users/${admin.userId}/password`, admin.token, body)).status).toBe(400);
    const response = await request(`directory/users/${user.userId}/password`, admin.token, body);
    expect(response.status).toBe(200);
    const [row] = await fixture.db.client`SELECT passwordHash FROM users WHERE id=${user.userId}`;
    expect(await Bun.password.verify(secret, String(row.passwordHash))).toBe(true);
    expect((await request('access', user.token)).status).toBe(401);
    const logs = await fixture.db.client`SELECT metadata FROM audit_logs WHERE userId=${admin.userId}`;
    expect(JSON.stringify(logs)).toContain('account.password.reset');
    expect(JSON.stringify(logs)).not.toContain(secret);
    expect(JSON.stringify(logs)).not.toContain('TestPassword123!');
    expect(JSON.stringify(logs)).not.toContain(row.passwordHash);
    const security = await (await request(`directory/users/${user.userId}/security`, admin.token)).json();
    expect(security.identity.hasPassword).toBe(true);
    expect(security.totalSessions).toBe(0);
    expect(JSON.stringify(security)).not.toContain('passwordHash');
    admin.account.root_admin = false;
    expect((await request(`directory/users/${user.userId}/password`, admin.token, body)).status).toBe(403);
  });
  test('session revocation is scoped to the target user, and does not revoke staff or unrelated accounts', async () => {
    const admin = await staff();
    const user = await register();
    const other = await register();
    const [otherSession] = await fixture.db.client`SELECT id FROM user_sessions WHERE userId=${other.userId}`;
    expect(
      (
        await request(`directory/users/${user.userId}/sessions/revoke`, admin.token, {
          reason,
          sessionId: otherSession.id,
        })
      ).status,
    ).toBe(200);
    expect((await request('access', other.token)).status).toBe(200);
    expect((await request(`directory/users/${admin.userId}/sessions/revoke`, admin.token, { reason })).status).toBe(
      400,
    );
    const s = await (await request(`directory/users/${user.userId}/security`, admin.token)).json();
    expect(s.sessions).toHaveLength(1);
    expect(JSON.stringify(s)).not.toContain(user.token);
    expect(
      (
        await request(`directory/users/${user.userId}/sessions/revoke`, admin.token, {
          reason,
          sessionId: s.sessions[0].id,
        })
      ).status,
    ).toBe(200);
    expect((await request('access', user.token)).status).toBe(401);
    expect((await request('overview', admin.token)).status).toBe(200);
  });
  test('staff notes are private, authored and audited, and IDs can be searched', async () => {
    const admin = await staff();
    const user = await register();
    const body = 'Support reviewed account recovery request';
    expect((await request(`directory/users/${user.userId}/notes`, user.token, { body })).status).toBe(403);
    expect((await request(`directory/users/${user.userId}/notes`, admin.token, { body: 'tiny' })).status).toBe(400);
    expect((await request(`directory/users/${user.userId}/notes`, admin.token, { body })).status).toBe(201);
    expect((await request(`directory/users/${user.userId}/security`, user.token)).status).toBe(403);
    const data = await (await request(`directory/users/${user.userId}/security`, admin.token)).json();
    expect(data.notes[0].body).toBe(body);
    expect(data.notes[0].author).toBeTruthy();
    expect((await request(`directory/users/${crypto.randomUUID()}/notes`, admin.token, { body })).status).toBe(404);
    const found = await (await request(`directory/users?q=${user.userId}`, admin.token)).json();
    expect(found.items.map((u: { id: string }) => u.id)).toEqual([user.userId]);
    expect(found.total).toBe(1);
  });
  test('requires both authorities and rechecks panel privilege on every mutation', async () => {
    const admin = await register();
    expect((await request('overview')).status).toBe(403);
    expect((await request('overview', admin.token)).status).toBe(403);
    const account = await grantTestAdmin(fixture, admin.userId, panel);
    expect(
      (
        await request(
          `directory/teams/${admin.teamId}/credits`,
          admin.token,
          { action: 'set', amountCents: 100, reason },
          'grant',
        )
      ).status,
    ).toBe(200);
    expect(await (await request('access', admin.token)).json()).toEqual({ allowed: true });
    account.root_admin = false;
    expect(
      (
        await request(
          `directory/teams/${admin.teamId}/credits`,
          admin.token,
          { action: 'add', amountCents: 100, reason },
          'revoked',
        )
      ).status,
    ).toBe(403);
    account.root_admin = true;
    await fixture.db.client`UPDATE users SET isAdmin=FALSE WHERE id=${admin.userId}`;
    expect((await request('overview', admin.token)).status).toBe(403);
  });
  test('fails closed when panel cannot verify staff', async () => {
    const admin = await staff();
    panel.stop();
    expect(
      (
        await request(
          `directory/teams/${admin.teamId}/credits`,
          admin.token,
          { action: 'add', amountCents: 100, reason },
          'outage',
        )
      ).status,
    ).toBe(403);
  });
  test('suspension revokes sessions, protects staff, and unsuspension does not revive old sessions', async () => {
    const admin = await staff();
    const user = await register();
    expect(
      (await request(`directory/users/${admin.userId}/suspension`, admin.token, { suspended: true, reason })).status,
    ).toBe(400);
    const second = await staff();
    expect(
      (await request(`directory/users/${second.userId}/suspension`, admin.token, { suspended: true, reason })).status,
    ).toBe(403);
    expect(
      (await request(`directory/users/${user.userId}/suspension`, admin.token, { suspended: true, reason })).status,
    ).toBe(200);
    expect(await fixture.db.client`SELECT * FROM user_sessions WHERE userId=${user.userId}`).toHaveLength(0);
    expect((await request('access', user.token)).status).toBe(401);
    expect(
      (await request(`directory/users/${user.userId}/suspension`, admin.token, { suspended: false, reason })).status,
    ).toBe(200);
    expect((await request('access', user.token)).status).toBe(401);
    expect(panel.requests.some((r) => /suspend/.test(r.path))).toBe(false);
  });
  test('directory projections do not expose hashes or panel credentials', async () => {
    const admin = await staff();
    const res = await request(`directory/users/${admin.userId}`, admin.token);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.teams).toHaveLength(1);
    expect(JSON.stringify(json)).not.toMatch(/password|encrypted|apiKey|clientKey|billingCustomer/);
  });
});

describe('audited wallet and resource adjustments', () => {
  test('credit adjustments are durable, replay safe, and audited once', async () => {
    const admin = await staff();
    const user = await register();
    const body = { action: 'add', amountCents: 12345, reason };
    const url = `directory/teams/${user.teamId}/credits`;
    const first = await request(url, admin.token, body, 'support-credit');
    expect(first.status).toBe(200);
    const changed = await first.json();
    const replay = await request(url, admin.token, body, 'support-credit');
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual(changed);
    expect(changed.balanceCents).toBe(user.balance + 12345);
    expect(
      await fixture.db.client`SELECT * FROM wallet_transactions WHERE tenantId=${user.teamId} AND source='admin'`,
    ).toHaveLength(1);
    expect(
      await fixture.db.client`SELECT * FROM audit_logs WHERE userId=${admin.userId} AND tenantId=${user.teamId}`,
    ).toHaveLength(1);
    expect((await request(url, admin.token, { ...body, amountCents: 1 }, 'support-credit')).status).toBe(409);
    expect((await request(url, admin.token, { action: 'set', amountCents: 0, reason }, 'set-zero')).status).toBe(200);
    expect((await request(url, admin.token, { action: 'remove', amountCents: 1, reason }, 'overdraw')).status).toBe(
      400,
    );
    const [team] = await fixture.db.client`SELECT creditsCents FROM tenants WHERE id=${user.teamId}`;
    expect(team.creditsCents).toBe(0);
  });
  test('rejects malformed money, resources, short reasons and missing records', async () => {
    const admin = await staff();
    for (const amountCents of [-1, 0, 1.5, '100', 1e20]) {
      expect(
        (await request(`directory/teams/${admin.teamId}/credits`, admin.token, { action: 'add', amountCents, reason }))
          .status,
      ).toBe(400);
    }
    expect(
      (
        await request(`directory/teams/${admin.teamId}/credits`, admin.token, {
          action: 'add',
          amountCents: 1,
          reason: 'test',
        })
      ).status,
    ).toBe(400);
    expect(
      (await request('directory/teams/missing/credits', admin.token, { action: 'add', amountCents: 100, reason }))
        .status,
    ).toBe(404);
    const extras = { extraMemoryMb: 4096, extraDiskMb: 8192, extraCpuPercent: 200, extraServerSlots: 2, reason };
    expect(
      (await request(`directory/teams/${admin.teamId}/resources`, admin.token, { ...extras, extraMemoryMb: -1 }))
        .status,
    ).toBe(400);
    expect((await request(`directory/teams/${admin.teamId}/resources`, admin.token, extras)).status).toBe(200);
    const [team] = await fixture.db.client`SELECT extraMemoryMb,extraServerSlots FROM tenants WHERE id=${admin.teamId}`;
    expect(team.extraMemoryMb).toBe(4096);
    expect(team.extraServerSlots).toBe(2);
    const [log] = await fixture.db
      .client`SELECT metadata FROM audit_logs WHERE userId=${admin.userId} ORDER BY createdAt DESC LIMIT 1`;
    expect(JSON.parse(log.metadata).operation).toBe('resources.adjustment');
  });
  test('resource pools cannot be reduced below allocated servers and failed daemon writes never report success', async () => {
    const admin = await staff();
    const user = await register();
    const { client } = fixture.db;
    const id = crypto.randomUUID();
    await client`INSERT INTO servers ${client([{ id, tenantId: user.teamId, pteroServerId: 123, pteroIdentifier: 'test1234', name: 'Test', eggId: 42, dockerImage: 'test', memoryMb: 100000, diskMb: 100000, cpuPercent: 10000, locationId: 1 }])}`;
    const response = await request(`directory/teams/${user.teamId}/resources`, admin.token, {
      extraMemoryMb: 0,
      extraDiskMb: 0,
      extraCpuPercent: 0,
      extraServerSlots: 0,
      reason,
    });
    expect(response.status).toBe(400);
    expect((await request(`directory/servers/${id}/suspension`, admin.token, { suspended: true, reason })).status).toBe(
      502,
    );
    const logs = await client`SELECT metadata FROM audit_logs WHERE tenantId=${user.teamId}`;
    expect(logs.map((r: { metadata: string }) => JSON.parse(r.metadata).operation)).toEqual([
      'server.suspension.requested',
    ]);
    expect(
      (await request('directory/servers/missing/suspension', admin.token, { suspended: true, reason })).status,
    ).toBe(404);
    expect(
      (
        await request(`directory/servers/${id}/resources`, admin.token, {
          memoryMb: 100000,
          diskMb: 100000,
          cpuPercent: 10000,
          reason,
        })
      ).status,
    ).toBe(409);
  });
  test('analytics is UTC, zero filled, and excludes internal transfers', async () => {
    const admin = await staff();
    await request(
      `directory/teams/${admin.teamId}/credits`,
      admin.token,
      { action: 'add', amountCents: 300, reason },
      'analytics',
    );
    const res = await request('analytics?days=7', admin.token);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.points).toHaveLength(7);
    expect(json.points.at(-1).day).toBe(new Date().toISOString().slice(0, 10));
    expect(json.points.at(-1).earnedCents).toBe(300);
    expect(json.points[0].users).toBe(0);
    expect((await request('overview', admin.token)).status).toBe(200);
  });
});
