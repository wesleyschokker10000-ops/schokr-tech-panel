/**
 * Wallet pockets routes (modules/tenants/routes/pockets.ts)
 *
 * Hermetic: the app is booted against a Bun.serve() fake Pterodactyl panel
 * (registration creates a tenant panel user) and an in-memory sqlite db.
 * Wallets are funded through the management API (api.management.apiKey is
 * overridden for this app instance only).
 *
 * Time-dependent state (lastInterestAt / lockedUntil) has no HTTP route that
 * can set it to arbitrary timestamps, so it is seeded with an UPDATE through
 * THIS app's own db client handle (createApp exposes it); the assertions
 * themselves all go through the HTTP surface.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { createApp } from '../index';
import { makeTestConfig } from './helpers';

const MGMT_KEY = 'pockets-test-management-key';
const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

interface PocketJson {
  id: string;
  tenantId: string;
  name: string;
  color: string;
  icon: string;
  type: string;
  balanceCents: number;
  interestRatePerDay: number;
  stakingDurationDays: number | null;
  lockedUntil: string | null;
  lastInterestAt: string | null;
}

interface ErrorJson {
  error: string;
}

interface WalletTransferJson {
  ok: boolean;
  walletBalanceCents: number;
  pocketBalanceCents: number;
}

interface PocketTransferJson {
  ok: boolean;
  fromPocketBalanceCents: number;
  toPocketBalanceCents: number;
}

interface DistributeJson {
  ok: boolean;
  distributed: number;
  message?: string;
  updates?: Array<{ pocketId: string; pocketName: string; interest: number; days: number }>;
}

interface TxJson {
  id: string;
  amountCents: number;
  type: string;
  description: string | null;
}

let fakePanel: ReturnType<typeof Bun.serve>;
let app: Awaited<ReturnType<typeof createApp>>['app'];
let db: Awaited<ReturnType<typeof createApp>>['db'];

beforeAll(async () => {
  let nextPteroUserId = 1;
  fakePanel = Bun.serve({
    port: 0,
    fetch(request) {
      const { pathname } = new URL(request.url);
      if (request.method === 'POST' && pathname === '/api/application/users') {
        return Response.json({ object: 'user', attributes: { id: nextPteroUserId++ } }, { status: 201 });
      }
      if (request.method === 'DELETE' && /^\/api\/application\/users\/\d+$/.test(pathname)) {
        return new Response(null, { status: 204 });
      }
      if (request.method === 'GET' && pathname === '/api/application/nests') {
        return Response.json({ data: [] });
      }
      if (request.method === 'GET' && /^\/api\/application\/nests\/\d+\/eggs$/.test(pathname)) {
        return Response.json({ data: [] });
      }
      if (request.method === 'GET' && pathname === '/api/application/servers') {
        return Response.json({ data: [] });
      }
      return Response.json({ error: `unhandled fake panel path: ${pathname}` }, { status: 501 });
    },
  });

  const cfg = await makeTestConfig({
    pterodactyl: {
      url: `http://127.0.0.1:${fakePanel.port}`,
      apiKey: 'test-app-key',
      clientKey: 'test-client-key',
    },
    api: { management: { apiKey: MGMT_KEY } },
  });
  const created = await createApp({ config: cfg, serve: false });
  created.jobs.stop();
  app = created.app;
  db = created.db;
});

afterAll(() => {
  fakePanel.stop(true);
});

function req(path: string, init?: RequestInit): Promise<Response> {
  return Promise.resolve(app.fetch(new Request(`http://pockets.test${path}`, init)));
}

function authHeaders(token: string, json = false): Record<string, string> {
  return json
    ? { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }
    : { Authorization: `Bearer ${token}` };
}

/** Registers a fresh user and returns its token + default tenant id. */
async function registerTenant(): Promise<{ token: string; tenantId: string }> {
  const suffix = Math.random().toString(36).slice(2, 10);
  const res = await req('/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: `pockets_${suffix}@test.com`,
      username: `pockets_${suffix}`,
      password: 'P@ssw0rd123',
    }),
  });
  expect(res.status).toBe(201);
  const { token } = (await res.json()) as { token: string };
  expect(token).toBeTruthy();

  const tenantsRes = await req('/tenants', { headers: authHeaders(token) });
  expect(tenantsRes.status).toBe(200);
  const tenants = (await tenantsRes.json()) as { items: Array<{ id: string }> };
  const tenantId = tenants.items[0]?.id;
  expect(tenantId).toBeTruthy();
  return { token, tenantId: String(tenantId) };
}

/** Credits the tenant wallet through the management API. */
async function fundWallet(tenantId: string, creditsCents: number): Promise<void> {
  const res = await req('/api/management/add', {
    method: 'POST',
    headers: { Authorization: `Bearer ${MGMT_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: tenantId, creditsCents, reason: 'test funding' }),
  });
  expect(res.status).toBe(200);
}

async function walletBalance(token: string, tenantId: string): Promise<number> {
  const res = await req(`/tenants/${tenantId}/wallet`, { headers: authHeaders(token) });
  expect(res.status).toBe(200);
  const json = (await res.json()) as { balanceCents: number };
  return json.balanceCents;
}

function createPocket(token: string, tenantId: string, body: Record<string, unknown>): Promise<Response> {
  return req(`/tenants/${tenantId}/wallet/pockets`, {
    method: 'POST',
    headers: authHeaders(token, true),
    body: JSON.stringify(body),
  });
}

async function createPocketOk(token: string, tenantId: string, body: Record<string, unknown>): Promise<PocketJson> {
  const res = await createPocket(token, tenantId, body);
  expect(res.status).toBe(200);
  return (await res.json()) as PocketJson;
}

async function listPockets(token: string, tenantId: string): Promise<PocketJson[]> {
  const res = await req(`/tenants/${tenantId}/wallet/pockets`, { headers: authHeaders(token) });
  expect(res.status).toBe(200);
  const json = (await res.json()) as { items: PocketJson[] };
  return json.items;
}

async function getPocket(token: string, tenantId: string, pocketId: string): Promise<PocketJson> {
  const pockets = await listPockets(token, tenantId);
  const pocket = pockets.find((p) => p.id === pocketId);
  expect(pocket).toBeDefined();
  return pocket as PocketJson;
}

function transfer(token: string, tenantId: string, pocketId: string, body: Record<string, unknown>): Promise<Response> {
  return req(`/tenants/${tenantId}/wallet/pockets/${pocketId}/transfer`, {
    method: 'POST',
    headers: authHeaders(token, true),
    body: JSON.stringify(body),
  });
}

function distributeInterest(token: string, tenantId: string): Promise<Response> {
  return req(`/tenants/${tenantId}/wallet/pockets/distribute-interest`, {
    method: 'POST',
    headers: authHeaders(token),
  });
}

async function listTransactions(token: string, tenantId: string): Promise<TxJson[]> {
  const res = await req(`/tenants/${tenantId}/wallet/transactions?pageSize=100`, {
    headers: authHeaders(token),
  });
  expect(res.status).toBe(200);
  const json = (await res.json()) as { items: TxJson[] };
  return json.items;
}

/** Seeds time-dependent pocket state that has no HTTP surface (see header). */
async function seedPocket(
  pocketId: string,
  fields: { lastInterestAt?: Date; lockedUntil?: Date | null },
): Promise<void> {
  if (fields.lastInterestAt !== undefined) {
    await db.client`UPDATE wallet_pockets SET lastInterestAt = ${fields.lastInterestAt.toISOString()} WHERE id = ${pocketId}`;
  }
  if (fields.lockedUntil !== undefined) {
    const value = fields.lockedUntil ? fields.lockedUntil.toISOString() : null;
    await db.client`UPDATE wallet_pockets SET lockedUntil = ${value} WHERE id = ${pocketId}`;
  }
}

describe('pocket creation', () => {
  test('creates a regular pocket by default with zero balance and no interest', async () => {
    const { token, tenantId } = await registerTenant();
    const pocket = await createPocketOk(token, tenantId, {});
    expect(pocket.type).toBe('regular');
    expect(pocket.name).toBe('New Pocket');
    expect(pocket.tenantId).toBe(tenantId);
    expect(Number(pocket.balanceCents)).toBe(0);
    expect(Number(pocket.interestRatePerDay)).toBe(0);
    expect(pocket.stakingDurationDays).toBeNull();
    expect(pocket.lockedUntil).toBeNull();
    expect(pocket.lastInterestAt).toBeNull();
  });

  test('rejects pocket names longer than 32 characters', async () => {
    const { token, tenantId } = await registerTenant();
    const longName = 'x'.repeat(50);
    const response = await createPocket(token, tenantId, { name: longName });
    expect(response.status).toBe(400);
    expect(await db.client`SELECT id FROM wallet_pockets WHERE tenantId = ${tenantId}`).toHaveLength(0);
  });

  test('savings pockets earn 0.1% per day', async () => {
    const { token, tenantId } = await registerTenant();
    const pocket = await createPocketOk(token, tenantId, { name: 'Rainy day', type: 'savings' });
    expect(pocket.type).toBe('savings');
    expect(Number(pocket.interestRatePerDay)).toBeCloseTo(0.001, 10);
    expect(pocket.lastInterestAt).toBeNull();
  });

  test('staking pockets map duration to the advertised rate', async () => {
    const { token, tenantId } = await registerTenant();
    const expectations: Array<[number, number]> = [
      [7, 0.01],
      [30, 0.02],
      [90, 0.03],
    ];
    for (const [days, rate] of expectations) {
      const pocket = await createPocketOk(token, tenantId, { type: 'staking', stakingDurationDays: days });
      expect(pocket.type).toBe('staking');
      expect(Number(pocket.stakingDurationDays)).toBe(days);
      expect(Number(pocket.interestRatePerDay)).toBeCloseTo(rate, 10);
      expect(pocket.lockedUntil).toBeNull(); // lock only starts on deposit
    }
  });

  test('rejects an invalid pocket type', async () => {
    const { token, tenantId } = await registerTenant();
    const res = await createPocket(token, tenantId, { type: 'offshore' });
    expect(res.status).toBe(400);
    const json = (await res.json()) as ErrorJson;
    expect(json.error).toBeString();
  });

  test('rejects staking pockets without a valid duration', async () => {
    const { token, tenantId } = await registerTenant();
    for (const body of [{ type: 'staking' }, { type: 'staking', stakingDurationDays: 14 }]) {
      const res = await createPocket(token, tenantId, body);
      expect(res.status).toBe(400);
      const json = (await res.json()) as ErrorJson;
      expect(json.error).toBeString();
    }
  });

  test('enforces the 10-pocket-per-tenant limit', async () => {
    const { token, tenantId } = await registerTenant();
    for (let i = 0; i < 10; i++) {
      await createPocketOk(token, tenantId, { name: `Pocket ${i}` });
    }
    const res = await createPocket(token, tenantId, { name: 'One too many' });
    expect(res.status).toBe(400);
    const json = (await res.json()) as ErrorJson;
    expect(json.error).toBe('Maximum 10 pockets allowed');
  });
});

describe('listing pockets', () => {
  test('lists the tenant pockets; rejects anonymous and non-member access', async () => {
    const { token, tenantId } = await registerTenant();
    const a = await createPocketOk(token, tenantId, { name: 'A' });
    const b = await createPocketOk(token, tenantId, { name: 'B', type: 'savings' });

    const items = await listPockets(token, tenantId);
    expect(items.length).toBe(2);
    const ids = items.map((p) => p.id);
    expect(ids).toContain(a.id);
    expect(ids).toContain(b.id);

    const anonRes = await req(`/tenants/${tenantId}/wallet/pockets`);
    expect(anonRes.status).toBe(401);

    const { token: strangerToken } = await registerTenant();
    const strangerRes = await req(`/tenants/${tenantId}/wallet/pockets`, {
      headers: authHeaders(strangerToken),
    });
    expect(strangerRes.status).toBe(403);
  });
});

describe('deposits and withdrawals', () => {
  test('deposit moves funds from the wallet into the pocket and records both transactions', async () => {
    const { token, tenantId } = await registerTenant();
    await fundWallet(tenantId, 10_000);
    const pocket = await createPocketOk(token, tenantId, { name: 'Spending' });

    const res = await transfer(token, tenantId, pocket.id, { amountCents: 4_000, direction: 'to_pocket' });
    expect(res.status).toBe(200);
    const json = (await res.json()) as WalletTransferJson;
    expect(json.ok).toBe(true);
    expect(json.walletBalanceCents).toBe(6_000);
    expect(json.pocketBalanceCents).toBe(4_000);

    expect(await walletBalance(token, tenantId)).toBe(6_000);
    const after = await getPocket(token, tenantId, pocket.id);
    expect(Number(after.balanceCents)).toBe(4_000);

    const txs = await listTransactions(token, tenantId);
    const pocketTxs = txs.filter((t) => t.type === 'pocket_transfer');
    expect(pocketTxs.map((t) => Number(t.amountCents)).toSorted((x, y) => x - y)).toEqual([-4_000, 4_000]);
  });

  test('deposit beyond the wallet balance is rejected and nothing moves', async () => {
    const { token, tenantId } = await registerTenant();
    await fundWallet(tenantId, 1_000);
    const pocket = await createPocketOk(token, tenantId, {});

    const res = await transfer(token, tenantId, pocket.id, { amountCents: 5_000, direction: 'to_pocket' });
    expect(res.status).toBe(400);
    const json = (await res.json()) as ErrorJson;
    expect(json.error).toBe('Insufficient balance');

    expect(await walletBalance(token, tenantId)).toBe(1_000);
    const after = await getPocket(token, tenantId, pocket.id);
    expect(Number(after.balanceCents)).toBe(0);
  });

  test('withdrawal moves funds back to the wallet', async () => {
    const { token, tenantId } = await registerTenant();
    await fundWallet(tenantId, 10_000);
    const pocket = await createPocketOk(token, tenantId, {});
    await transfer(token, tenantId, pocket.id, { amountCents: 4_000, direction: 'to_pocket' });

    const res = await transfer(token, tenantId, pocket.id, { amountCents: 1_500, direction: 'from_pocket' });
    expect(res.status).toBe(200);
    const json = (await res.json()) as WalletTransferJson;
    expect(json.ok).toBe(true);
    expect(json.walletBalanceCents).toBe(7_500);
    expect(json.pocketBalanceCents).toBe(2_500);
  });

  test('withdrawal beyond the pocket balance is rejected', async () => {
    const { token, tenantId } = await registerTenant();
    await fundWallet(tenantId, 5_000);
    const pocket = await createPocketOk(token, tenantId, {});
    await transfer(token, tenantId, pocket.id, { amountCents: 1_000, direction: 'to_pocket' });

    const res = await transfer(token, tenantId, pocket.id, { amountCents: 2_000, direction: 'from_pocket' });
    expect(res.status).toBe(400);
    const json = (await res.json()) as ErrorJson;
    expect(json.error).toBe('Insufficient pocket balance');

    expect(await walletBalance(token, tenantId)).toBe(4_000);
    const after = await getPocket(token, tenantId, pocket.id);
    expect(Number(after.balanceCents)).toBe(1_000);
  });

  test('rejects invalid amounts and unknown directions', async () => {
    const { token, tenantId } = await registerTenant();
    await fundWallet(tenantId, 1_000);
    const pocket = await createPocketOk(token, tenantId, {});

    for (const amountCents of [0, -5, 'not-a-number']) {
      const res = await transfer(token, tenantId, pocket.id, { amountCents, direction: 'to_pocket' });
      expect(res.status).toBe(400);
      const json = (await res.json()) as ErrorJson;
      expect(json.error).toBeString();
    }

    const res = await transfer(token, tenantId, pocket.id, { amountCents: 100, direction: 'sideways' });
    expect(res.status).toBe(400);
    const json = (await res.json()) as ErrorJson;
    expect(json.error).toBeString();
  });

  test('returns 404 for an unknown pocket', async () => {
    const { token, tenantId } = await registerTenant();
    const res = await transfer(token, tenantId, crypto.randomUUID(), {
      amountCents: 100,
      direction: 'to_pocket',
    });
    expect(res.status).toBe(404);
    const json = (await res.json()) as ErrorJson;
    expect(json.error).toBe('Pocket not found');
  });
});

describe('pocket-to-pocket transfers', () => {
  test('moves funds between pockets and starts the interest clock on a savings destination', async () => {
    const { token, tenantId } = await registerTenant();
    await fundWallet(tenantId, 5_000);
    const from = await createPocketOk(token, tenantId, { name: 'Source' });
    const to = await createPocketOk(token, tenantId, { name: 'Dest', type: 'savings' });
    await transfer(token, tenantId, from.id, { amountCents: 3_000, direction: 'to_pocket' });

    const res = await transfer(token, tenantId, from.id, {
      amountCents: 1_200,
      direction: 'to_pocket_id',
      toPocketId: to.id,
    });
    expect(res.status).toBe(200);
    const json = (await res.json()) as PocketTransferJson;
    expect(json.ok).toBe(true);
    expect(json.fromPocketBalanceCents).toBe(1_800);
    expect(json.toPocketBalanceCents).toBe(1_200);

    const dest = await getPocket(token, tenantId, to.id);
    expect(dest.lastInterestAt).not.toBeNull();
    // Wallet untouched by pocket-to-pocket moves
    expect(await walletBalance(token, tenantId)).toBe(2_000);
  });

  test('rejects transferring to the same pocket', async () => {
    const { token, tenantId } = await registerTenant();
    await fundWallet(tenantId, 2_000);
    const pocket = await createPocketOk(token, tenantId, {});
    await transfer(token, tenantId, pocket.id, { amountCents: 1_000, direction: 'to_pocket' });

    const res = await transfer(token, tenantId, pocket.id, {
      amountCents: 100,
      direction: 'to_pocket_id',
      toPocketId: pocket.id,
    });
    expect(res.status).toBe(400);
    const json = (await res.json()) as ErrorJson;
    expect(json.error).toBe('Cannot transfer to same pocket');
  });

  test('rejects a missing destination pocket', async () => {
    const { token, tenantId } = await registerTenant();
    const pocket = await createPocketOk(token, tenantId, {});
    const res = await transfer(token, tenantId, pocket.id, {
      amountCents: 100,
      direction: 'to_pocket_id',
      toPocketId: crypto.randomUUID(),
    });
    expect(res.status).toBe(404);
    const json = (await res.json()) as ErrorJson;
    expect(json.error).toBe('Destination pocket not found');
  });

  test('rejects transfers beyond the source pocket balance', async () => {
    const { token, tenantId } = await registerTenant();
    await fundWallet(tenantId, 2_000);
    const from = await createPocketOk(token, tenantId, {});
    const to = await createPocketOk(token, tenantId, {});
    await transfer(token, tenantId, from.id, { amountCents: 500, direction: 'to_pocket' });

    const res = await transfer(token, tenantId, from.id, {
      amountCents: 1_000,
      direction: 'to_pocket_id',
      toPocketId: to.id,
    });
    expect(res.status).toBe(400);
    const json = (await res.json()) as ErrorJson;
    expect(json.error).toBe('Insufficient pocket balance');

    const source = await getPocket(token, tenantId, from.id);
    expect(Number(source.balanceCents)).toBe(500);
  });

  // A deposit into a staking pocket commits to the lock period regardless of
  // the funding source: pocket-to-pocket transfers must lock the destination
  // exactly like wallet->pocket deposits, or funds would earn the 1-3%/day
  // staking rate while remaining withdrawable at any time.
  test('transferring into a staking pocket via to_pocket_id starts (or extends) the staking lock', async () => {
    const { token, tenantId } = await registerTenant();
    await fundWallet(tenantId, 5_000);
    const regular = await createPocketOk(token, tenantId, {});
    const staking = await createPocketOk(token, tenantId, { type: 'staking', stakingDurationDays: 7 });
    await transfer(token, tenantId, regular.id, { amountCents: 3_000, direction: 'to_pocket' });

    const before = Date.now();
    const moveRes = await transfer(token, tenantId, regular.id, {
      amountCents: 2_000,
      direction: 'to_pocket_id',
      toPocketId: staking.id,
    });
    const after = Date.now();
    expect(moveRes.status).toBe(200);
    const stakingAfter = await getPocket(token, tenantId, staking.id);
    expect(Number(stakingAfter.balanceCents)).toBe(2_000);
    expect(stakingAfter.lockedUntil).not.toBeNull();
    const lockMs = new Date(String(stakingAfter.lockedUntil)).getTime();
    expect(lockMs).toBeGreaterThanOrEqual(before + 7 * DAY_MS - 5);
    expect(lockMs).toBeLessThanOrEqual(after + 7 * DAY_MS + 5);

    const withdrawRes = await transfer(token, tenantId, staking.id, { amountCents: 2_000, direction: 'from_pocket' });
    expect(withdrawRes.status).toBe(400);
    const withdrawJson = (await withdrawRes.json()) as ErrorJson;
    expect(withdrawJson.error).toStartWith('Staking is locked');

    // An existing lock longer than a fresh one is kept
    const farLock = new Date(Date.now() + 30 * DAY_MS);
    await seedPocket(staking.id, { lockedUntil: farLock });
    const secondMove = await transfer(token, tenantId, regular.id, {
      amountCents: 500,
      direction: 'to_pocket_id',
      toPocketId: staking.id,
    });
    expect(secondMove.status).toBe(200);
    const extended = await getPocket(token, tenantId, staking.id);
    expect(new Date(String(extended.lockedUntil)).getTime()).toBe(farLock.getTime());
  });

  // The lock must also hold on the way OUT: a locked staking pocket cannot
  // move funds to another pocket (which would otherwise be an instant unlock).
  test('locked staking pocket cannot transfer out via to_pocket_id', async () => {
    const { token, tenantId } = await registerTenant();
    await fundWallet(tenantId, 5_000);
    const staking = await createPocketOk(token, tenantId, { type: 'staking', stakingDurationDays: 7 });
    const regular = await createPocketOk(token, tenantId, {});
    await transfer(token, tenantId, staking.id, { amountCents: 3_000, direction: 'to_pocket' });

    const hopRes = await transfer(token, tenantId, staking.id, {
      amountCents: 3_000,
      direction: 'to_pocket_id',
      toPocketId: regular.id,
    });
    expect(hopRes.status).toBe(400);
    const hopJson = (await hopRes.json()) as ErrorJson;
    expect(hopJson.error).toStartWith('Staking is locked');
    const stakingAfter = await getPocket(token, tenantId, staking.id);
    expect(Number(stakingAfter.balanceCents)).toBe(3_000);

    // After the lock expires, the hop succeeds
    await seedPocket(staking.id, { lockedUntil: new Date(Date.now() - 1000) });
    const afterExpiry = await transfer(token, tenantId, staking.id, {
      amountCents: 3_000,
      direction: 'to_pocket_id',
      toPocketId: regular.id,
    });
    expect(afterExpiry.status).toBe(200);
    const regularAfter = await getPocket(token, tenantId, regular.id);
    expect(Number(regularAfter.balanceCents)).toBe(3_000);
  });
});

describe('pocket deletion', () => {
  test('refuses to delete a non-empty pocket (funds are not auto-returned)', async () => {
    const { token, tenantId } = await registerTenant();
    await fundWallet(tenantId, 2_000);
    const pocket = await createPocketOk(token, tenantId, {});
    await transfer(token, tenantId, pocket.id, { amountCents: 1_000, direction: 'to_pocket' });

    const res = await req(`/tenants/${tenantId}/wallet/pockets/${pocket.id}`, {
      method: 'DELETE',
      headers: authHeaders(token),
    });
    expect(res.status).toBe(400);
    const json = (await res.json()) as ErrorJson;
    expect(json.error).toBe('Pocket must be empty before deletion');
    // Pocket and its funds are intact
    const after = await getPocket(token, tenantId, pocket.id);
    expect(Number(after.balanceCents)).toBe(1_000);
  });

  test('deletes an empty pocket once funds were withdrawn back to the wallet', async () => {
    const { token, tenantId } = await registerTenant();
    await fundWallet(tenantId, 2_000);
    const pocket = await createPocketOk(token, tenantId, {});
    await transfer(token, tenantId, pocket.id, { amountCents: 1_000, direction: 'to_pocket' });
    await transfer(token, tenantId, pocket.id, { amountCents: 1_000, direction: 'from_pocket' });
    expect(await walletBalance(token, tenantId)).toBe(2_000);

    const res = await req(`/tenants/${tenantId}/wallet/pockets/${pocket.id}`, {
      method: 'DELETE',
      headers: authHeaders(token),
    });
    expect(res.status).toBe(200);
    const json = (await res.json()) as { ok: boolean };
    expect(json.ok).toBe(true);
    const items = await listPockets(token, tenantId);
    expect(items.find((p) => p.id === pocket.id)).toBeUndefined();
  });

  test('refuses to delete a locked staking pocket until the lock expires', async () => {
    const { token, tenantId } = await registerTenant();
    const pocket = await createPocketOk(token, tenantId, { type: 'staking', stakingDurationDays: 7 });
    // No HTTP route reaches "empty but still locked" (deposits lock AND fund the
    // pocket; withdrawals are blocked while locked), so seed the lock directly.
    await seedPocket(pocket.id, { lockedUntil: new Date(Date.now() + 3 * DAY_MS) });

    const lockedRes = await req(`/tenants/${tenantId}/wallet/pockets/${pocket.id}`, {
      method: 'DELETE',
      headers: authHeaders(token),
    });
    expect(lockedRes.status).toBe(400);
    const lockedJson = (await lockedRes.json()) as ErrorJson;
    expect(lockedJson.error).toStartWith('Cannot delete locked staking pocket');

    await seedPocket(pocket.id, { lockedUntil: new Date(Date.now() - HOUR_MS) });
    const expiredRes = await req(`/tenants/${tenantId}/wallet/pockets/${pocket.id}`, {
      method: 'DELETE',
      headers: authHeaders(token),
    });
    expect(expiredRes.status).toBe(200);
  });

  test('returns 404 for an unknown pocket', async () => {
    const { token, tenantId } = await registerTenant();
    const res = await req(`/tenants/${tenantId}/wallet/pockets/${crypto.randomUUID()}`, {
      method: 'DELETE',
      headers: authHeaders(token),
    });
    expect(res.status).toBe(404);
  });
});

describe('staking locks', () => {
  test('a deposit locks the staking pocket for its duration and blocks withdrawals', async () => {
    const { token, tenantId } = await registerTenant();
    await fundWallet(tenantId, 5_000);
    const pocket = await createPocketOk(token, tenantId, { type: 'staking', stakingDurationDays: 7 });

    const before = Date.now();
    const depositRes = await transfer(token, tenantId, pocket.id, { amountCents: 2_000, direction: 'to_pocket' });
    const after = Date.now();
    expect(depositRes.status).toBe(200);

    const locked = await getPocket(token, tenantId, pocket.id);
    expect(locked.lockedUntil).not.toBeNull();
    expect(locked.lastInterestAt).not.toBeNull();
    const lockMs = new Date(String(locked.lockedUntil)).getTime();
    expect(lockMs).toBeGreaterThanOrEqual(before + 7 * DAY_MS - 5);
    expect(lockMs).toBeLessThanOrEqual(after + 7 * DAY_MS + 5);

    const withdrawRes = await transfer(token, tenantId, pocket.id, { amountCents: 500, direction: 'from_pocket' });
    expect(withdrawRes.status).toBe(400);
    const json = (await withdrawRes.json()) as ErrorJson;
    expect(json.error).toStartWith('Staking is locked');

    const unchanged = await getPocket(token, tenantId, pocket.id);
    expect(Number(unchanged.balanceCents)).toBe(2_000);
    expect(await walletBalance(token, tenantId)).toBe(3_000);
  });

  test('additional deposits extend the lock, keeping the longer end date', async () => {
    const { token, tenantId } = await registerTenant();
    await fundWallet(tenantId, 5_000);
    const pocket = await createPocketOk(token, tenantId, { type: 'staking', stakingDurationDays: 7 });
    await transfer(token, tenantId, pocket.id, { amountCents: 1_000, direction: 'to_pocket' });

    // Lock nearly expired: a new deposit restarts the full 7-day lock
    await seedPocket(pocket.id, { lockedUntil: new Date(Date.now() + 1 * DAY_MS) });
    const before = Date.now();
    await transfer(token, tenantId, pocket.id, { amountCents: 1_000, direction: 'to_pocket' });
    let current = await getPocket(token, tenantId, pocket.id);
    expect(new Date(String(current.lockedUntil)).getTime()).toBeGreaterThanOrEqual(before + 7 * DAY_MS - 5);

    // Existing lock longer than a fresh one: it is kept
    const farLock = new Date(Date.now() + 30 * DAY_MS);
    await seedPocket(pocket.id, { lockedUntil: farLock });
    await transfer(token, tenantId, pocket.id, { amountCents: 1_000, direction: 'to_pocket' });
    current = await getPocket(token, tenantId, pocket.id);
    expect(new Date(String(current.lockedUntil)).getTime()).toBe(farLock.getTime());
  });

  test('withdrawals succeed once the lock has expired', async () => {
    const { token, tenantId } = await registerTenant();
    await fundWallet(tenantId, 5_000);
    const pocket = await createPocketOk(token, tenantId, { type: 'staking', stakingDurationDays: 7 });
    await transfer(token, tenantId, pocket.id, { amountCents: 2_000, direction: 'to_pocket' });

    await seedPocket(pocket.id, { lockedUntil: new Date(Date.now() - HOUR_MS) });
    const res = await transfer(token, tenantId, pocket.id, { amountCents: 500, direction: 'from_pocket' });
    expect(res.status).toBe(200);
    const json = (await res.json()) as WalletTransferJson;
    expect(json.pocketBalanceCents).toBe(1_500);
    expect(json.walletBalanceCents).toBe(3_500);
  });
});

describe('savings interest', () => {
  test('deposit settles accrued interest on the PRE-deposit balance before crediting', async () => {
    const { token, tenantId } = await registerTenant();
    await fundWallet(tenantId, 20_000);
    const pocket = await createPocketOk(token, tenantId, { name: 'Savings', type: 'savings' });
    await transfer(token, tenantId, pocket.id, { amountCents: 10_000, direction: 'to_pocket' });

    // 2.5 days of accrual -> 2 full days of interest on the 10_000 balance
    await seedPocket(pocket.id, { lastInterestAt: new Date(Date.now() - (2 * DAY_MS + 12 * HOUR_MS)) });

    const depositTime = Date.now();
    const res = await transfer(token, tenantId, pocket.id, { amountCents: 5_000, direction: 'to_pocket' });
    expect(res.status).toBe(200);
    const json = (await res.json()) as WalletTransferJson;
    // floor(10_000 * 0.001 * 2) = 20 settled on the old balance, then +5_000.
    // Were interest settled AFTER the deposit it would be 30 (15_030 total).
    expect(json.pocketBalanceCents).toBe(15_020);
    // The wallet only paid the deposit, never the interest
    expect(json.walletBalanceCents).toBe(5_000);

    const interestTxs = (await listTransactions(token, tenantId)).filter((t) =>
      t.description?.startsWith('Interest earned'),
    );
    expect(interestTxs.length).toBe(1);
    expect(Number(interestTxs[0].amountCents)).toBe(20);
    expect(interestTxs[0].type).toBe('adjustment');
    expect(interestTxs[0].description).toBe('Interest earned: 2 day(s) at 0.1% per day');

    // The deposit restarts the interest clock at "now"
    const after = await getPocket(token, tenantId, pocket.id);
    expect(new Date(String(after.lastInterestAt)).getTime()).toBeGreaterThanOrEqual(depositTime - 5);

    // ...so an immediate distribution finds nothing accrued
    const distRes = await distributeInterest(token, tenantId);
    expect(distRes.status).toBe(200);
    const dist = (await distRes.json()) as DistributeJson;
    expect(dist.distributed).toBe(0);
  });

  test('withdrawal settles accrued interest on the PRE-withdrawal balance before debiting', async () => {
    const { token, tenantId } = await registerTenant();
    await fundWallet(tenantId, 20_000);
    const pocket = await createPocketOk(token, tenantId, { name: 'Savings', type: 'savings' });
    await transfer(token, tenantId, pocket.id, { amountCents: 10_000, direction: 'to_pocket' });

    // 2.5 days of accrual -> 2 full days of interest on the 10_000 balance
    await seedPocket(pocket.id, { lastInterestAt: new Date(Date.now() - (2 * DAY_MS + 12 * HOUR_MS)) });

    const res = await transfer(token, tenantId, pocket.id, { amountCents: 5_000, direction: 'from_pocket' });
    expect(res.status).toBe(200);
    const json = (await res.json()) as WalletTransferJson;
    // floor(10_000 * 0.001 * 2) = 20 settled on the old balance, then -5_000.
    // Were interest settled AFTER the debit (or never) it would be 10 (or 0).
    expect(json.pocketBalanceCents).toBe(5_020);
    // The wallet only received the withdrawal, never the interest
    expect(json.walletBalanceCents).toBe(15_000);

    const interestTxs = (await listTransactions(token, tenantId)).filter((t) =>
      t.description?.startsWith('Interest earned'),
    );
    expect(interestTxs.length).toBe(1);
    expect(Number(interestTxs[0].amountCents)).toBe(20);
    expect(interestTxs[0].type).toBe('adjustment');
  });

  test('distribute-interest mints accrued days once; an immediate second call mints nothing', async () => {
    const { token, tenantId } = await registerTenant();
    await fundWallet(tenantId, 10_000);
    const pocket = await createPocketOk(token, tenantId, { name: 'Savings', type: 'savings' });
    await transfer(token, tenantId, pocket.id, { amountCents: 10_000, direction: 'to_pocket' });

    // 3 days + 1 hour of accrual -> exactly 3 full days claimable
    await seedPocket(pocket.id, { lastInterestAt: new Date(Date.now() - (3 * DAY_MS + HOUR_MS)) });

    const firstRes = await distributeInterest(token, tenantId);
    expect(firstRes.status).toBe(200);
    const first = (await firstRes.json()) as DistributeJson;
    expect(first.ok).toBe(true);
    expect(first.distributed).toBe(30); // floor(10_000 * 0.001 * 3)
    expect(first.updates?.length).toBe(1);
    expect(first.updates?.[0].pocketId).toBe(pocket.id);
    expect(first.updates?.[0].days).toBe(3);
    expect(first.updates?.[0].interest).toBe(30);

    const afterFirst = await getPocket(token, tenantId, pocket.id);
    expect(Number(afterFirst.balanceCents)).toBe(10_030);

    // The claim advanced lastInterestAt by 3 whole days, leaving <1 day accrued:
    // a second sequential call must not mint again.
    const secondRes = await distributeInterest(token, tenantId);
    expect(secondRes.status).toBe(200);
    const second = (await secondRes.json()) as DistributeJson;
    expect(second.distributed).toBe(0);
    expect(second.updates?.length).toBe(0);

    const afterSecond = await getPocket(token, tenantId, pocket.id);
    expect(Number(afterSecond.balanceCents)).toBe(10_030);

    const interestTxs = (await listTransactions(token, tenantId)).filter((t) =>
      t.description?.startsWith('Interest earned'),
    );
    expect(interestTxs.length).toBe(1);
  });

  test('distribute-interest reports no eligible pockets when none accrue', async () => {
    const { token, tenantId } = await registerTenant();
    await createPocketOk(token, tenantId, {}); // regular pocket never accrues
    const res = await distributeInterest(token, tenantId);
    expect(res.status).toBe(200);
    const json = (await res.json()) as DistributeJson;
    expect(json.ok).toBe(true);
    expect(json.distributed).toBe(0);
    expect(json.message).toBe('No eligible pockets for interest');
  });
});
