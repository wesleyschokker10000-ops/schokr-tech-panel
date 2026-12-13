import { afterEach, beforeEach, expect, test } from 'bun:test';
import { makeTestApp, startFakePanel, grantTestAdmin } from './helpers';
import { changeWalletBalance, transferWallet } from '../lib/wallet/service';
import { awardReferral } from '../lib/rewards/referrals';
import { claimDailyReward } from '../lib/rewards/daily';
import { startAfk, accrueAfk } from '../lib/rewards/afk';
import { requireFeature } from '../lib/features';
let fixture: Awaited<ReturnType<typeof makeTestApp>>;
let panel: ReturnType<typeof startFakePanel>;
beforeEach(async () => {
  panel = startFakePanel();
  fixture = await makeTestApp({
    pterodactyl: panel.pterodactyl,
    jobs: { enabled: false },
    locations: [
      { id: 1, slug: 'bucharest', name: 'Bucharest' },
      { id: 2, slug: 'bangkok', name: 'Bangkok' },
    ],
  });
});
afterEach(async () => {
  await fixture.dispose();
  panel.stop();
});
const reason = 'Reviewed support request';
async function register() {
  const username = 'user_' + crypto.randomUUID().slice(0, 8);
  const res = await fixture.app.request('/api/auth/register', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username, email: username + '@example.com', password: 'TestPassword123!' }),
  });
  expect(res.status).toBe(201);
  const auth = (await res.json()) as { token: string; userId: string };
  const [t] = await fixture.db.client`SELECT id FROM tenants WHERE ownerUserId=${auth.userId}`;
  return { ...auth, teamId: String(t.id), email: username + '@example.com' };
}
async function staff() {
  const u = await register();
  await grantTestAdmin(fixture, u.userId, panel);
  return u;
}
function req(path: string, token: string, body?: unknown) {
  return fixture.app.request('/api/admin/' + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
async function credit(id: string, amountCents: number) {
  return fixture.db.client.begin((tx) =>
    changeWalletBalance(tx as typeof fixture.db.client, {
      tenantId: id,
      amountCents,
      source: 'admin',
      description: 'Test credit',
    }),
  );
}
async function balance(id: string) {
  return Number((await fixture.db.client`SELECT creditsCents FROM tenants WHERE id=${id}`)[0].creditsCents);
}
async function control(token: string, feature: string, scope = 'global') {
  return req('controls', token, {
    feature,
    paused: true,
    scope,
    revision: null,
    reason,
    message: 'Temporarily paused for maintenance',
  });
}
test('reversal retries compensate once and preserve the original entry', async () => {
  const a = await staff();
  const u = await register();
  const entry = await credit(u.teamId, 1200);
  const path = `wallet/history/${entry.transactionId}/reverse`;
  for (const r of await Promise.all(Array.from({ length: 4 }, () => req(path, a.token, { reason }))))
    expect(r.status).toBe(200);
  expect(await balance(u.teamId)).toBe(0);
  expect(await fixture.db.client`SELECT * FROM wallet_reversals`).toHaveLength(1);
  expect(await fixture.db.client`SELECT * FROM wallet_transactions`).toHaveLength(2);
});
test('transfer reversal is atomic across both wallets and refuses an overdrawn recipient', async () => {
  const a = await staff();
  const b = await register();
  await credit(a.teamId, 1000);
  await fixture.db.client.begin((tx) =>
    transferWallet(tx as typeof fixture.db.client, a.teamId, b.teamId, 600, 'a', 'b', 'transfer-op'),
  );
  const [entry] = await fixture.db
    .client`SELECT id FROM wallet_transactions WHERE tenantId=${a.teamId} AND source='transfer'`;
  await credit(b.teamId, -500);
  expect((await req(`wallet/history/${entry.id}/reverse`, a.token, { reason })).status).toBe(400);
  expect(await balance(a.teamId)).toBe(400);
  expect(await balance(b.teamId)).toBe(100);
  expect(await fixture.db.client`SELECT * FROM wallet_reversals`).toHaveLength(0);
  await credit(b.teamId, 500);
  expect((await req(`wallet/history/${entry.id}/reverse`, a.token, { reason })).status).toBe(200);
  expect(await balance(a.teamId)).toBe(1000);
  expect(await balance(b.teamId)).toBe(0);
  expect(await fixture.db.client`SELECT * FROM wallet_reversals`).toHaveLength(2);
  const [other] = await fixture.db
    .client`SELECT id FROM wallet_transactions WHERE tenantId=${b.teamId} AND source='transfer'`;
  expect((await req(`wallet/history/${other.id}/reverse`, a.token, { reason })).status).toBe(409);
});
test('all operational directories require admin authority and unsafe pocket reversals are refused', async () => {
  const a = await staff();
  const u = await register();
  for (const p of ['wallet/history', 'referrals', 'teams', 'billing/purchases', 'controls']) {
    expect((await req(p, u.token)).status).toBe(403);
    expect((await req(p, a.token)).status).toBe(200);
  }
  await fixture.db
    .client`INSERT INTO wallet_transactions ${fixture.db.client([{ id: 'pocket-entry', tenantId: u.teamId, amountCents: 100, type: 'pocket_transfer', source: 'pocket_transfer' }])}`;
  expect((await req('wallet/history/pocket-entry/reverse', a.token, { reason })).status).toBe(400);
});
test('persistent controls enforce global precedence and reject stale or invalid scope writes', async () => {
  const a = await staff();
  expect((await control(a.token, 'serverCreation', '1')).status).toBe(200);
  await expect(requireFeature(fixture.db.client, 'serverCreation', '1')).rejects.toThrow('Temporarily paused');
  await requireFeature(fixture.db.client, 'serverCreation', '2');
  expect((await control(a.token, 'serverCreation', '1')).status).toBe(409);
  expect((await control(a.token, 'serverCreation')).status).toBe(200);
  await expect(requireFeature(fixture.db.client, 'serverCreation', '2')).rejects.toThrow();
  expect((await control(a.token, 'dailyRewards', '1')).status).toBe(400);
});
test('registration pause leaves staff access working; AFK and reward pauses stop payouts and transfers', async () => {
  const a = await staff();
  const u = await register();
  await startAfk(fixture.db.client, u.userId, u.teamId);
  await control(a.token, 'afk');
  expect(await fixture.db.client`SELECT * FROM afk_sessions`).toHaveLength(0);
  expect(await accrueAfk(fixture.db.client, Date.now() + 60000)).toBe(0);
  await expect(startAfk(fixture.db.client, u.userId, u.teamId)).rejects.toThrow();
  await control(a.token, 'dailyRewards');
  await expect(claimDailyReward(fixture.db.client, u.userId, u.teamId)).rejects.toThrow();
  await credit(u.teamId, 1000);
  await control(a.token, 'walletTransfers');
  await expect(
    fixture.db.client.begin((tx) =>
      transferWallet(tx as typeof fixture.db.client, u.teamId, a.teamId, 100, 'a', 'b', 'paused'),
    ),
  ).rejects.toThrow();
  expect(await balance(u.teamId)).toBe(1000);
  await control(a.token, 'registrations');
  const res = await fixture.app.request('/api/auth/register', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}',
  });
  expect(res.status).toBe(503);
  expect((await req('overview', a.token)).status).toBe(200);
});
test('rejected referrals cannot pay; approval cannot bypass verification', async () => {
  const a = await staff();
  const r = await register();
  const u = await register();
  const { client } = fixture.db;
  await client`UPDATE users SET referredByUserId=${r.userId},discordId='claimant' WHERE id=${u.userId}`;
  await client`UPDATE users SET discordId='referrer' WHERE id=${r.userId}`;
  expect((await req(`referrals/${u.userId}/review`, a.token, { decision: 'rejected', reason })).status).toBe(200);
  expect(await awardReferral(client, u.userId, r.userId, 'claimant')).toBeNull();
  await client`UPDATE users SET discordId=NULL WHERE id=${u.userId}`;
  const approved = await req(`referrals/${u.userId}/review`, a.token, { decision: 'approved', reason });
  expect(approved.status).toBe(200);
  expect((await approved.json()).awarded).toBe(false);
  expect(await balance(u.teamId)).toBe(0);
});
test('membership and ownership controls protect owners and linked panel administrators', async () => {
  const a = await staff();
  const owner = await register();
  const next = await register();
  expect((await req(`teams/${owner.teamId}/member/remove`, a.token, { userId: owner.userId, reason })).status).toBe(
    400,
  );
  expect(
    (await req(`teams/${owner.teamId}/member`, a.token, { email: next.email, role: 'role:foreign', reason })).status,
  ).toBe(400);
  expect((await req(`teams/${owner.teamId}/member`, a.token, { email: next.email, role: 'user', reason })).status).toBe(
    200,
  );
  expect((await req(`teams/${owner.teamId}/owner`, a.token, { email: next.email, reason })).status).toBe(200);
  expect((await fixture.db.client`SELECT ownerUserId FROM tenants WHERE id=${owner.teamId}`)[0].ownerUserId).toBe(
    next.userId,
  );
  expect((await req(`teams/${a.teamId}/owner`, a.token, { email: next.email, reason })).status).toBe(403);
  expect((await req(`directory/users/${next.userId}/team-limit`, a.token, { maxTenants: 4, reason })).status).toBe(200);
});
test('billing cannot invent a payment and paid orders are never credited twice', async () => {
  const a = await staff();
  await fixture.db
    .client`INSERT INTO billing_purchases ${fixture.db.client([{ id: 'order', tenantId: a.teamId, amountUsdCents: 500, creditsCents: 1000, status: 'pending' }])}`;
  expect((await req('billing/purchases/order/retry', a.token, { reason })).status).toBe(409);
  await fixture.db.client`UPDATE billing_purchases SET status='paid' WHERE id='order'`;
  expect((await req('billing/purchases/order/retry', a.token, { reason })).status).toBe(200);
  expect(await balance(a.teamId)).toBe(0);
});
test('paused public operations return the configured message and never reach provisioners', async () => {
  const a = await staff();
  const u = await register();
  const { client } = fixture.db;
  await client`INSERT INTO eggs ${client([{ id: crypto.randomUUID(), nestId: 1, eggId: 42, name: 'Test', dockerImage: 'test', startup: 'test', environment: '{}' }])}`;
  await control(a.token, 'serverCreation', '1');
  const create = await fixture.app.request(`/api/tenants/${u.teamId}/servers`, {
    method: 'POST',
    headers: { authorization: 'Bearer ' + u.token, 'content-type': 'application/json' },
    body: JSON.stringify({
      name: 'Paused',
      eggId: 42,
      memoryMb: 256,
      diskMb: 256,
      cpuPercent: 50,
      location: 'bucharest',
    }),
  });
  expect(create.status).toBe(503);
  expect(panel.requests.filter((r) => r.method === 'POST' && r.path === '/api/application/servers')).toHaveLength(0);
  await control(a.token, 'dailyRewards');
  const claim = await fixture.app.request(`/api/tenants/${u.teamId}/rewards/claim`, {
    method: 'POST',
    headers: { authorization: 'Bearer ' + u.token },
  });
  expect(claim.status).toBe(503);
  expect(await claim.json()).toEqual({ error: 'Temporarily paused for maintenance' });
  await control(a.token, 'referrals');
  const referral = await fixture.app.request('/api/rewards/referral/claim', {
    method: 'POST',
    headers: { authorization: 'Bearer ' + u.token, 'content-type': 'application/json' },
    body: '{}',
  });
  expect(referral.status).toBe(503);
  await control(a.token, 'storePurchases');
  const store = await fixture.app.request(`/api/tenants/${u.teamId}/store/purchase`, {
    method: 'POST',
    headers: { authorization: 'Bearer ' + u.token, 'content-type': 'application/json' },
    body: '{}',
  });
  expect(store.status).toBe(503);
});
test('legacy transfers and deleted-pocket interest cannot mint main-wallet credits through reversal', async () => {
  const a = await staff();
  const u = await register();
  for (const entry of [
    { id: 'legacy', amountCents: -100, type: 'transfer', source: 'unknown' },
    { id: 'old-interest', amountCents: 100, type: 'adjustment', source: 'pocket_interest' },
  ]) {
    await fixture.db.client`INSERT INTO wallet_transactions ${fixture.db.client([{ ...entry, tenantId: u.teamId }])}`;
    expect((await req(`wallet/history/${entry.id}/reverse`, a.token, { reason })).status).toBe(400);
  }
  expect(await balance(u.teamId)).toBe(0);
});

test('admins can change team plans and the Plus location grace follows', async () => {
  const a = await staff();
  const u = await register();
  await fixture.db.client`INSERT INTO location_access ${fixture.db.client([{ locationId: 1, plusOnly: true }])}`;
  await fixture.db.client`INSERT INTO servers ${fixture.db.client([
    {
      id: crypto.randomUUID(),
      tenantId: u.teamId,
      pteroServerId: 999,
      pteroIdentifier: 'plustest1',
      name: 'Plus server',
      eggId: 1,
      dockerImage: 'test',
      memoryMb: 512,
      diskMb: 512,
      cpuPercent: 50,
      locationId: 1,
      extraAllocationSlots: 0,
      snapshotSlots: 3,
      createdAt: new Date().toISOString(),
    },
  ])}`;
  expect((await req('billing/subscriptions', u.token)).status).toBe(403);
  const listed = await req(`billing/subscriptions?page=1&q=${encodeURIComponent(u.email)}&state=all`, a.token);
  expect(listed.status).toBe(200);
  expect(((await listed.json()) as { items: { id: string }[] }).items.some((item) => item.id === u.teamId)).toBe(true);

  let res = await req(`billing/subscriptions/${u.teamId}/plan`, a.token, {
    plan: 'plus',
    days: 30,
    reason,
  });
  expect(res.status).toBe(200);
  expect(((await res.json()) as { plan: { plus: boolean } }).plan.plus).toBe(true);
  const [active] = await fixture.db.client`SELECT status, paidUntil FROM team_subscriptions WHERE tenantId=${u.teamId}`;
  expect(active.status).toBe('active');
  expect(new Date(active.paidUntil).getTime()).toBeGreaterThan(Date.now() + 29 * 86400000);

  res = await req(`billing/subscriptions/${u.teamId}/plan`, a.token, { plan: 'free', reason });
  expect(res.status).toBe(200);
  const downgraded = (await res.json()) as { plan: { plus: boolean }; grace: { active: boolean } };
  expect(downgraded.plan.plus).toBe(false);
  expect(downgraded.grace.active).toBe(true);
  const [grace] = await fixture.db.client`SELECT startedAt FROM plus_location_grace WHERE tenantId=${u.teamId}`;
  expect(grace.startedAt).toBeTruthy();

  const userGrace = await fixture.app.request(`/api/tenants/${u.teamId}/billing/plus-location-grace`, {
    headers: { authorization: 'Bearer ' + u.token },
  });
  expect(userGrace.status).toBe(200);
  const graceBody = (await userGrace.json()) as { plus: boolean; active: boolean; servers: unknown[] };
  expect(graceBody.plus).toBe(false);
  expect(graceBody.active).toBe(true);
  expect(graceBody.servers).toHaveLength(1);

  const detail = await req(`billing/subscriptions/${u.teamId}`, a.token);
  expect(detail.status).toBe(200);
  const detailBody = (await detail.json()) as { plan: { plus: boolean }; grace: { active: boolean } };
  expect(detailBody.plan.plus).toBe(false);
  expect(detailBody.grace.active).toBe(true);
});
