/**
 * Management API module tests (modules/management-api).
 *
 * Covers the bearer-key auth contract (lib/management-api/auth.ts), balance
 * lookup by tenantId and by handle, credit adjustments (set/add/remove with
 * validateCreditsCents rejections), transaction history paging incl. NaN
 * params, transaction detail, and the analytics routes.
 *
 * Hermetic: a fake Pterodactyl panel is served via Bun.serve so registration
 * (which creates a panel user per tenant) and the startup jobs never touch
 * the live panel from config.yml.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { makeTestApp } from './helpers';

const MGMT_KEY = 'mgmt-test-key-3f9a1c77';
const MGMT_AUTH = { Authorization: `Bearer ${MGMT_KEY}` };

type TestApp = Awaited<ReturnType<typeof makeTestApp>>['app'];

// ---------------------------------------------------------------------------
// Response shapes (mirrors modules/management-api/routes/*.ts)
// ---------------------------------------------------------------------------

interface ErrorBody {
  error: string;
}

interface BalanceBody {
  tenantId: string;
  tenantName: string | null;
  walletAddress: string | null;
  balanceCents: number;
  balanceCredits: number;
}

interface AdjustmentBody {
  success: boolean;
  tenantId: string;
  previousBalance: number;
  newBalance: number;
  difference?: number;
  amountAdded?: number;
  amountRemoved?: number;
  transactionId: string;
}

interface HistoryEntry {
  id: string;
  amountCents: number;
  amountCredits: number;
  type: string;
  description: string | null;
  counterparty: string | null;
  createdAt: string;
}

interface HistoryBody {
  tenantId: string;
  transactions: HistoryEntry[];
  limit: number;
  offset: number;
  total: number;
}

interface TransactionDetailBody extends HistoryEntry {
  tenantId: string;
  tenantName: string | null;
  walletAddress: string | null;
}

interface LeaderboardEntry {
  rank: number;
  tenantId: string;
  tenantName: string;
  walletAddress: string | null;
  balanceCents: number;
  balanceCredits: number;
}

interface LeaderboardBody {
  leaderboard: LeaderboardEntry[];
  total: number;
}

interface StatsBody {
  tenants: {
    total: number;
    totalCreditsCents: number;
    totalCredits: number;
    avgCreditsCents: number;
    avgCredits: number;
    maxCreditsCents: number;
    minCreditsCents: number;
  };
  transactions: {
    total: number;
    totalAddedCents: number;
    totalRemovedCents: number;
    totalAdded: number;
    totalRemoved: number;
  };
}

// ---------------------------------------------------------------------------
// Fake Pterodactyl panel (Bun.serve, port 0) — handles exactly what app
// startup jobs and user registration need; everything else is 501.
// ---------------------------------------------------------------------------

let panel: ReturnType<typeof Bun.serve>;
let nextPanelUserId = 1;

function startFakePanel() {
  return Bun.serve({
    port: 0,
    fetch(req) {
      const { pathname } = new URL(req.url);
      if (req.method === 'POST' && pathname === '/api/application/users') {
        return Response.json({ object: 'user', attributes: { id: nextPanelUserId++ } }, { status: 201 });
      }
      if (req.method === 'DELETE' && /^\/api\/application\/users\/\d+$/.test(pathname)) {
        return new Response(null, { status: 204 });
      }
      if (req.method === 'GET' && pathname === '/api/application/nests') {
        return Response.json({ data: [] });
      }
      if (req.method === 'GET' && pathname === '/api/application/servers') {
        return Response.json({ data: [] });
      }
      return Response.json({ error: 'unhandled fake panel path', path: pathname }, { status: 501 });
    },
  });
}

// ---------------------------------------------------------------------------
// App boot: one app with a real management key, plus apps with each of the
// "key not configured" placeholder values from lib/management-api/auth.ts.
// ---------------------------------------------------------------------------

let app: TestApp;
let placeholderApp: TestApp;
let insecureDefaultApp: TestApp;
let changeMePrefixApp: TestApp;
let missingKeyApp: TestApp;

beforeAll(async () => {
  panel = startFakePanel();
  const pterodactyl = {
    url: `http://127.0.0.1:${panel.port}`,
    apiKey: 'test-app-key',
    clientKey: 'test-client-key',
  };
  const mk = (apiKey?: string) =>
    makeTestApp({ pterodactyl, api: { management: apiKey === undefined ? {} : { apiKey } } });

  const [good, placeholder, insecure, prefix, missing] = await Promise.all([
    mk(MGMT_KEY),
    mk('CHANGE_ME_management_api_key'),
    mk('default_insecure_key_change_in_production'),
    mk('change_me_rotate_this_key'),
    mk(undefined),
  ]);
  app = good.app;
  placeholderApp = placeholder.app;
  insecureDefaultApp = insecure.app;
  changeMePrefixApp = prefix.app;
  missingKeyApp = missing.app;
});

afterAll(() => {
  panel.stop(true);
});

// ---------------------------------------------------------------------------
// HTTP helpers (against the good-key app unless stated otherwise)
// ---------------------------------------------------------------------------

function randSuffix() {
  return Math.random().toString(36).slice(2, 10);
}

async function registerUser(): Promise<{ token: string }> {
  const res = await app.request('/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: `mgmt_${randSuffix()}@test.com`,
      username: `mgmt_${randSuffix()}`,
      password: 'P@ssw0rd123',
    }),
  });
  expect(res.status).toBe(201);
  const json = (await res.json()) as { token: string };
  expect(json.token).toBeTruthy();
  return { token: json.token };
}

async function defaultTenantId(token: string): Promise<string> {
  const res = await app.request('/tenants', {
    headers: { Authorization: `Bearer ${token}` },
  });
  expect(res.status).toBe(200);
  const json = (await res.json()) as { items: Array<{ id: string }> };
  expect(json.items?.[0]?.id).toBeTruthy();
  return json.items[0].id;
}

/** Registers a fresh user and returns its default tenant (creditsCents = 0). */
async function freshTenant(): Promise<{ token: string; tenantId: string }> {
  const { token } = await registerUser();
  const tenantId = await defaultTenantId(token);
  return { token, tenantId };
}

async function setHandle(token: string, tenantId: string, handle: string): Promise<void> {
  const res = await app.request(`/tenants/${tenantId}/wallet/settings`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ handle }),
  });
  expect(res.status).toBe(200);
  const json = (await res.json()) as { ok: boolean; handle: string | null };
  expect(json.handle).toBe(handle);
}

function mgmt(path: string, init?: RequestInit, target: TestApp = app) {
  return target.request(`/api/management${path}`, init);
}

function mgmtGet(path: string, headers: Record<string, string> = MGMT_AUTH, target: TestApp = app) {
  return mgmt(path, { headers }, target);
}

function mgmtPost(path: string, body: unknown, headers: Record<string, string> = MGMT_AUTH) {
  return mgmt(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}

async function addCredits(tenantId: string, creditsCents: number, reason?: string): Promise<AdjustmentBody> {
  const res = await mgmtPost('/add', { identifier: tenantId, creditsCents, reason });
  expect(res.status).toBe(200);
  return (await res.json()) as AdjustmentBody;
}

async function getBalance(identifier: string): Promise<BalanceBody> {
  const res = await mgmtGet(`/balance?identifier=${encodeURIComponent(identifier)}`);
  expect(res.status).toBe(200);
  return (await res.json()) as BalanceBody;
}

// ---------------------------------------------------------------------------
// Auth contract
// ---------------------------------------------------------------------------

describe('management API auth', () => {
  const allRoutes: Array<{ method: 'GET' | 'POST'; path: string }> = [
    { method: 'GET', path: '/balance?identifier=x' },
    { method: 'GET', path: '/history?identifier=x' },
    { method: 'GET', path: '/transaction/some-id' },
    { method: 'GET', path: '/leaderboard' },
    { method: 'GET', path: '/stats' },
    { method: 'POST', path: '/set' },
    { method: 'POST', path: '/add' },
    { method: 'POST', path: '/remove' },
  ];

  test('every management route returns 401 without Authorization', async () => {
    for (const { method, path } of allRoutes) {
      const res = await mgmt(path, { method });
      expect(res.status).toBe(401);
      const json = (await res.json()) as ErrorBody;
      expect(json.error).toBe('Unauthorized');
    }
  });

  test('x-api-key header is not honored — bearer only', async () => {
    const res = await mgmtGet('/stats', { 'x-api-key': MGMT_KEY });
    expect(res.status).toBe(401);
  });

  test('raw key without the "Bearer " prefix is rejected', async () => {
    const res = await mgmtGet('/stats', { Authorization: MGMT_KEY });
    expect(res.status).toBe(401);
  });

  test('lowercase "bearer" scheme is rejected (prefix match is exact)', async () => {
    const res = await mgmtGet('/stats', { Authorization: `bearer ${MGMT_KEY}` });
    expect(res.status).toBe(401);
  });

  test('wrong bearer key is rejected', async () => {
    const wrong = await mgmtGet('/stats', { Authorization: 'Bearer totally-wrong-key' });
    expect(wrong.status).toBe(401);
    // near-miss: same key with one extra character
    const nearMiss = await mgmtGet('/stats', { Authorization: `Bearer ${MGMT_KEY}x` });
    expect(nearMiss.status).toBe(401);
  });

  test('correct bearer key authorizes', async () => {
    const res = await mgmtGet('/stats');
    expect(res.status).toBe(200);
  });

  test('placeholder key "CHANGE_ME_management_api_key" disables the API even with a matching bearer', async () => {
    const res = await mgmtGet('/stats', { Authorization: 'Bearer CHANGE_ME_management_api_key' }, placeholderApp);
    expect(res.status).toBe(401);
  });

  test('placeholder key "default_insecure_key_change_in_production" disables the API', async () => {
    const res = await mgmtGet(
      '/stats',
      { Authorization: 'Bearer default_insecure_key_change_in_production' },
      insecureDefaultApp,
    );
    expect(res.status).toBe(401);
  });

  test('any key starting with CHANGE_ME (case-insensitive) disables the API', async () => {
    const res = await mgmtGet('/stats', { Authorization: 'Bearer change_me_rotate_this_key' }, changeMePrefixApp);
    expect(res.status).toBe(401);
  });

  test('unset api.management.apiKey disables the API', async () => {
    const res = await mgmtGet('/stats', { Authorization: 'Bearer ' }, missingKeyApp);
    expect(res.status).toBe(401);
    const noHeader = await mgmtGet('/stats', {}, missingKeyApp);
    expect(noHeader.status).toBe(401);
  });
});

// ---------------------------------------------------------------------------
// GET /balance
// ---------------------------------------------------------------------------

describe('GET /api/management/balance', () => {
  test('400 when identifier is missing', async () => {
    const res = await mgmtGet('/balance');
    expect(res.status).toBe(400);
    const json = (await res.json()) as ErrorBody;
    expect(json.error).toBe('Missing identifier parameter');
  });

  test('looks up by tenantId — fresh tenant has zero balance and no wallet address', async () => {
    const { tenantId } = await freshTenant();
    const body = await getBalance(tenantId);
    expect(body.tenantId).toBe(tenantId);
    expect(body.tenantName).toBe('Default');
    expect(body.walletAddress).toBeNull();
    expect(body.balanceCents).toBe(0);
    expect(body.balanceCredits).toBe(0);
  });

  test('looks up by handle (wallet address) and reports balanceCredits = balanceCents / 100', async () => {
    const { token, tenantId } = await freshTenant();
    const handle = `m${randSuffix()}`;
    await setHandle(token, tenantId, handle);
    await addCredits(tenantId, 250);

    const body = await getBalance(handle);
    expect(body.tenantId).toBe(tenantId);
    expect(body.walletAddress).toBe(handle);
    expect(body.balanceCents).toBe(250);
    expect(body.balanceCredits).toBe(2.5);
  });

  test('404 for an unknown identifier', async () => {
    const res = await mgmtGet(`/balance?identifier=${crypto.randomUUID()}`);
    expect(res.status).toBe(404);
    const json = (await res.json()) as ErrorBody;
    expect(json.error).toBe('Tenant not found');
  });
});

// ---------------------------------------------------------------------------
// POST /add
// ---------------------------------------------------------------------------

describe('POST /api/management/add', () => {
  test('validateCreditsCents rejections and missing-field handling', async () => {
    const { tenantId } = await freshTenant();

    const missingIdentifier = await mgmtPost('/add', { creditsCents: 100 });
    expect(missingIdentifier.status).toBe(400);
    expect(((await missingIdentifier.json()) as ErrorBody).error).toBeString();

    const missingAmount = await mgmtPost('/add', { identifier: tenantId });
    expect(missingAmount.status).toBe(400);
    expect(((await missingAmount.json()) as ErrorBody).error).toBeString();

    const emptyBody = await mgmt('/add', { method: 'POST', headers: MGMT_AUTH });
    expect(emptyBody.status).toBe(400);
    expect(((await emptyBody.json()) as ErrorBody).error).toBeString();

    const nonInteger = await mgmtPost('/add', { identifier: tenantId, creditsCents: 12.5 });
    expect(nonInteger.status).toBe(400);
    expect(((await nonInteger.json()) as ErrorBody).error).toBeString();

    const stringAmount = await mgmtPost('/add', { identifier: tenantId, creditsCents: '100' });
    expect(stringAmount.status).toBe(400);
    expect(((await stringAmount.json()) as ErrorBody).error).toBeString();

    const negative = await mgmtPost('/add', { identifier: tenantId, creditsCents: -100 });
    expect(negative.status).toBe(400);
    expect(((await negative.json()) as ErrorBody).error).toBeString();

    const zero = await mgmtPost('/add', { identifier: tenantId, creditsCents: 0 });
    expect(zero.status).toBe(400);
    expect(((await zero.json()) as ErrorBody).error).toBeString();

    // none of the rejected calls changed the balance
    const balance = await getBalance(tenantId);
    expect(balance.balanceCents).toBe(0);
  });

  test('adds credits and reports previous/new balances', async () => {
    const { tenantId } = await freshTenant();

    const first = await addCredits(tenantId, 500, 'first top-up');
    expect(first.success).toBe(true);
    expect(first.tenantId).toBe(tenantId);
    expect(first.previousBalance).toBe(0);
    expect(first.newBalance).toBe(500);
    expect(first.amountAdded).toBe(500);
    expect(typeof first.transactionId).toBe('string');
    expect(first.transactionId.length).toBeGreaterThan(0);

    const second = await addCredits(tenantId, 250);
    expect(second.previousBalance).toBe(500);
    expect(second.newBalance).toBe(750);

    const balance = await getBalance(tenantId);
    expect(balance.balanceCents).toBe(750);
  });

  test('404 for an unknown tenant', async () => {
    const res = await mgmtPost('/add', { identifier: crypto.randomUUID(), creditsCents: 100 });
    expect(res.status).toBe(404);
    expect(((await res.json()) as ErrorBody).error).toBe('Tenant not found');
  });
});

// ---------------------------------------------------------------------------
// POST /remove
// ---------------------------------------------------------------------------

describe('POST /api/management/remove', () => {
  test('rejects negative and non-integer amounts', async () => {
    const { tenantId } = await freshTenant();

    const negative = await mgmtPost('/remove', { identifier: tenantId, creditsCents: -50 });
    expect(negative.status).toBe(400);
    expect(((await negative.json()) as ErrorBody).error).toBeString();

    const fractional = await mgmtPost('/remove', { identifier: tenantId, creditsCents: 0.5 });
    expect(fractional.status).toBe(400);
    expect(((await fractional.json()) as ErrorBody).error).toBeString();
  });

  test('400 Insufficient balance when removing more than the tenant holds', async () => {
    const { tenantId } = await freshTenant();
    await addCredits(tenantId, 100);

    const res = await mgmtPost('/remove', { identifier: tenantId, creditsCents: 101 });
    expect(res.status).toBe(400);
    expect(((await res.json()) as ErrorBody).error).toMatch(/Insufficient balance/);

    const balance = await getBalance(tenantId);
    expect(balance.balanceCents).toBe(100);
  });

  test('removes credits and reports previous/new balances', async () => {
    const { tenantId } = await freshTenant();
    await addCredits(tenantId, 300);

    const res = await mgmtPost('/remove', { identifier: tenantId, creditsCents: 120 });
    expect(res.status).toBe(200);
    const body = (await res.json()) as AdjustmentBody;
    expect(body.success).toBe(true);
    expect(body.previousBalance).toBe(300);
    expect(body.newBalance).toBe(180);
    expect(body.amountRemoved).toBe(120);
    expect(typeof body.transactionId).toBe('string');

    const balance = await getBalance(tenantId);
    expect(balance.balanceCents).toBe(180);
  });

  test('removing the exact balance down to zero is allowed', async () => {
    const { tenantId } = await freshTenant();
    await addCredits(tenantId, 75);
    const res = await mgmtPost('/remove', { identifier: tenantId, creditsCents: 75 });
    expect(res.status).toBe(200);
    expect(((await res.json()) as AdjustmentBody).newBalance).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// POST /set
// ---------------------------------------------------------------------------

describe('POST /api/management/set', () => {
  test('sets an absolute balance and reports the signed difference', async () => {
    const { tenantId } = await freshTenant();

    const up = await mgmtPost('/set', { identifier: tenantId, creditsCents: 1234 });
    expect(up.status).toBe(200);
    const upBody = (await up.json()) as AdjustmentBody;
    expect(upBody.success).toBe(true);
    expect(upBody.previousBalance).toBe(0);
    expect(upBody.newBalance).toBe(1234);
    expect(upBody.difference).toBe(1234);

    const down = await mgmtPost('/set', { identifier: tenantId, creditsCents: 200 });
    expect(down.status).toBe(200);
    const downBody = (await down.json()) as AdjustmentBody;
    expect(downBody.previousBalance).toBe(1234);
    expect(downBody.newBalance).toBe(200);
    expect(downBody.difference).toBe(-1034);

    const balance = await getBalance(tenantId);
    expect(balance.balanceCents).toBe(200);
  });

  test('set rejects negative balances and preserves the existing balance', async () => {
    const { tenantId } = await freshTenant();
    const res = await mgmtPost('/set', { identifier: tenantId, creditsCents: -250 });
    expect(res.status).toBe(400);
    expect((await getBalance(tenantId)).balanceCents).toBe(0);
  });

  test('set still rejects non-integer amounts', async () => {
    const { tenantId } = await freshTenant();
    const res = await mgmtPost('/set', { identifier: tenantId, creditsCents: 99.9 });
    expect(res.status).toBe(400);
    expect(((await res.json()) as ErrorBody).error).toBeString();
  });

  test('404 for an unknown tenant', async () => {
    const res = await mgmtPost('/set', { identifier: crypto.randomUUID(), creditsCents: 100 });
    expect(res.status).toBe(404);
    expect(((await res.json()) as ErrorBody).error).toBe('Tenant not found');
  });
});

// ---------------------------------------------------------------------------
// GET /history
// ---------------------------------------------------------------------------

/** Seeds three adjustment transactions with distinct createdAt timestamps. */
async function seedHistory(tenantId: string): Promise<void> {
  await addCredits(tenantId, 300, 'seed one');
  await Bun.sleep(3); // createdAt has millisecond resolution; keep ordering deterministic
  await addCredits(tenantId, 200, 'seed two');
  await Bun.sleep(3);
  const res = await mgmtPost('/remove', { identifier: tenantId, creditsCents: 100, reason: 'seed three' });
  expect(res.status).toBe(200);
}

describe('GET /api/management/history', () => {
  test('400 when identifier is missing and 404 for unknown tenants', async () => {
    const missing = await mgmtGet('/history');
    expect(missing.status).toBe(400);
    expect(((await missing.json()) as ErrorBody).error).toBe('Missing identifier parameter');

    const unknown = await mgmtGet(`/history?identifier=${crypto.randomUUID()}`);
    expect(unknown.status).toBe(404);
    expect(((await unknown.json()) as ErrorBody).error).toBe('Tenant not found');
  });

  test('returns transactions newest-first with default paging', async () => {
    const { tenantId } = await freshTenant();
    await seedHistory(tenantId);

    const res = await mgmtGet(`/history?identifier=${tenantId}`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as HistoryBody;
    expect(body.tenantId).toBe(tenantId);
    expect(body.limit).toBe(50);
    expect(body.offset).toBe(0);
    expect(body.transactions.length).toBe(3);
    expect(body.total).toBe(3);

    // newest first
    expect(body.transactions.map((t) => t.amountCents)).toEqual([-100, 200, 300]);
    for (let i = 1; i < body.transactions.length; i++) {
      expect(body.transactions[i - 1].createdAt >= body.transactions[i].createdAt).toBe(true);
    }
    for (const t of body.transactions) {
      expect(t.type).toBe('adjustment');
      expect(t.amountCredits).toBe(t.amountCents / 100);
      expect(t.counterparty).toBeNull();
      expect(typeof t.id).toBe('string');
    }
    expect(body.transactions.map((t) => t.description)).toEqual(['seed three', 'seed two', 'seed one']);
  });

  test('history also resolves the tenant by handle', async () => {
    const { token, tenantId } = await freshTenant();
    const handle = `h${randSuffix()}`;
    await setHandle(token, tenantId, handle);
    await addCredits(tenantId, 42);

    const res = await mgmtGet(`/history?identifier=${handle}`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as HistoryBody;
    expect(body.tenantId).toBe(tenantId);
    expect(body.transactions.length).toBe(1);
    expect(body.transactions[0].amountCents).toBe(42);
  });

  test('limit/offset paging returns disjoint, exhaustive pages', async () => {
    const { tenantId } = await freshTenant();
    await seedHistory(tenantId);

    const page1Res = await mgmtGet(`/history?identifier=${tenantId}&limit=2&offset=0`);
    const page1 = (await page1Res.json()) as HistoryBody;
    expect(page1.limit).toBe(2);
    expect(page1.offset).toBe(0);
    expect(page1.transactions.length).toBe(2);
    expect(page1.total).toBe(2); // total reflects the returned page, not the full count

    const page2Res = await mgmtGet(`/history?identifier=${tenantId}&limit=2&offset=2`);
    const page2 = (await page2Res.json()) as HistoryBody;
    expect(page2.offset).toBe(2);
    expect(page2.transactions.length).toBe(1);

    const ids = new Set([...page1.transactions, ...page2.transactions].map((t) => t.id));
    expect(ids.size).toBe(3);

    const beyond = await mgmtGet(`/history?identifier=${tenantId}&limit=2&offset=50`);
    const beyondBody = (await beyond.json()) as HistoryBody;
    expect(beyondBody.transactions.length).toBe(0);
    expect(beyondBody.total).toBe(0);
  });

  test('NaN and out-of-range paging params fall back to safe defaults', async () => {
    const { tenantId } = await freshTenant();
    await seedHistory(tenantId);

    const nan = await mgmtGet(`/history?identifier=${tenantId}&limit=abc&offset=xyz`);
    expect(nan.status).toBe(200);
    const nanBody = (await nan.json()) as HistoryBody;
    expect(nanBody.limit).toBe(50);
    expect(nanBody.offset).toBe(0);
    expect(nanBody.transactions.length).toBe(3);

    const zeroLimit = await mgmtGet(`/history?identifier=${tenantId}&limit=0`);
    expect(((await zeroLimit.json()) as HistoryBody).limit).toBe(1);

    const negativeLimit = await mgmtGet(`/history?identifier=${tenantId}&limit=-7`);
    expect(((await negativeLimit.json()) as HistoryBody).limit).toBe(1);

    const hugeLimit = await mgmtGet(`/history?identifier=${tenantId}&limit=9999`);
    expect(((await hugeLimit.json()) as HistoryBody).limit).toBe(100);

    const negativeOffset = await mgmtGet(`/history?identifier=${tenantId}&offset=-5`);
    const negOffBody = (await negativeOffset.json()) as HistoryBody;
    expect(negOffBody.offset).toBe(0);
    expect(negOffBody.transactions.length).toBe(3);
  });
});

// ---------------------------------------------------------------------------
// GET /transaction/:id
// ---------------------------------------------------------------------------

describe('GET /api/management/transaction/:id', () => {
  test('returns the full transaction detail joined to the tenant', async () => {
    const { token, tenantId } = await freshTenant();
    const handle = `t${randSuffix()}`;
    await setHandle(token, tenantId, handle);
    const adjustment = await addCredits(tenantId, 640, 'detail probe');

    const res = await mgmtGet(`/transaction/${adjustment.transactionId}`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as TransactionDetailBody;
    expect(body.id).toBe(adjustment.transactionId);
    expect(body.tenantId).toBe(tenantId);
    expect(body.tenantName).toBe('Default');
    expect(body.walletAddress).toBe(handle);
    expect(body.amountCents).toBe(640);
    expect(body.amountCredits).toBe(6.4);
    expect(body.type).toBe('adjustment');
    expect(body.description).toBe('detail probe');
    expect(body.counterparty).toBeNull();
    expect(typeof body.createdAt).toBe('string');
    expect(Number.isNaN(Date.parse(body.createdAt))).toBe(false);
  });

  test('default descriptions are applied when no reason is given', async () => {
    const { tenantId } = await freshTenant();
    const adjustment = await addCredits(tenantId, 10);
    const res = await mgmtGet(`/transaction/${adjustment.transactionId}`);
    expect(res.status).toBe(200);
    expect(((await res.json()) as TransactionDetailBody).description).toBe('Credits added via API');
  });

  test('404 for an unknown transaction id', async () => {
    const res = await mgmtGet(`/transaction/${crypto.randomUUID()}`);
    expect(res.status).toBe(404);
    expect(((await res.json()) as ErrorBody).error).toBe('Transaction not found');
  });
});

// ---------------------------------------------------------------------------
// Analytics: GET /leaderboard and GET /stats
// ---------------------------------------------------------------------------

describe('management analytics', () => {
  test('leaderboard ranks tenants by balance descending with 1-based ranks', async () => {
    const { tenantId } = await freshTenant();
    // Make this tenant the unambiguous richest in the shared app DB.
    const set = await mgmtPost('/set', { identifier: tenantId, creditsCents: 99_999_999 });
    expect(set.status).toBe(200);

    const res = await mgmtGet('/leaderboard');
    expect(res.status).toBe(200);
    const body = (await res.json()) as LeaderboardBody;
    expect(Array.isArray(body.leaderboard)).toBe(true);
    expect(body.total).toBe(body.leaderboard.length);
    expect(body.leaderboard.length).toBeGreaterThan(0);

    expect(body.leaderboard[0].tenantId).toBe(tenantId);
    expect(body.leaderboard[0].balanceCents).toBe(99_999_999);
    expect(body.leaderboard[0].balanceCredits).toBe(999_999.99);

    body.leaderboard.forEach((entry, i) => {
      expect(entry.rank).toBe(i + 1);
      expect(typeof entry.tenantName).toBe('string');
      if (i > 0) {
        expect(body.leaderboard[i - 1].balanceCents).toBeGreaterThanOrEqual(entry.balanceCents);
      }
    });
  });

  test('leaderboard respects the limit param', async () => {
    await freshTenant(); // ensure at least one tenant exists
    const res = await mgmtGet('/leaderboard?limit=1');
    expect(res.status).toBe(200);
    const body = (await res.json()) as LeaderboardBody;
    expect(body.leaderboard.length).toBe(1);
    expect(body.total).toBe(1);
    expect(body.leaderboard[0].rank).toBe(1);
  });

  test('leaderboard falls back to the default limit when limit is not a number', async () => {
    await freshTenant(); // ensure at least one tenant exists
    const res = await mgmtGet('/leaderboard?limit=abc');
    expect(res.status).toBe(200);
    const body = (await res.json()) as LeaderboardBody;
    expect(body.total).toBe(body.leaderboard.length);
    expect(body.leaderboard.length).toBeGreaterThan(0);
    expect(body.leaderboard[0].rank).toBe(1);
  });

  test('stats reports tenant and transaction aggregates with consistent cents/credits pairs', async () => {
    const { tenantId } = await freshTenant();
    await addCredits(tenantId, 700);
    const removed = await mgmtPost('/remove', { identifier: tenantId, creditsCents: 300 });
    expect(removed.status).toBe(200);

    const res = await mgmtGet('/stats');
    expect(res.status).toBe(200);
    const body = (await res.json()) as StatsBody;

    // tenants block
    expect(body.tenants.total).toBeGreaterThanOrEqual(1);
    expect(Number.isFinite(body.tenants.totalCreditsCents)).toBe(true);
    expect(body.tenants.totalCredits).toBe(body.tenants.totalCreditsCents / 100);
    expect(Number.isInteger(body.tenants.avgCreditsCents)).toBe(true);
    expect(body.tenants.avgCredits).toBe(body.tenants.avgCreditsCents / 100);
    expect(body.tenants.maxCreditsCents).toBeGreaterThanOrEqual(body.tenants.minCreditsCents);
    expect(body.tenants.maxCreditsCents).toBeGreaterThanOrEqual(400); // our tenant holds 400

    // transactions block
    expect(body.transactions.total).toBeGreaterThanOrEqual(2);
    expect(body.transactions.totalAddedCents).toBeGreaterThanOrEqual(700);
    expect(body.transactions.totalRemovedCents).toBeGreaterThanOrEqual(300);
    expect(body.transactions.totalAdded).toBe(body.transactions.totalAddedCents / 100);
    expect(body.transactions.totalRemoved).toBe(body.transactions.totalRemovedCents / 100);
  });

  test('stats on a pristine app returns all-zero aggregates', async () => {
    // The placeholder apps cannot serve management routes; spin a tiny check
    // through the missing-key app is impossible too — instead verify the
    // zero-state via a dedicated app with a configured key and empty DB.
    const { app: emptyApp } = await makeTestApp({
      pterodactyl: {
        url: `http://127.0.0.1:${panel.port}`,
        apiKey: 'test-app-key',
        clientKey: 'test-client-key',
      },
      api: { management: { apiKey: MGMT_KEY } },
    });

    const res = await emptyApp.request('/api/management/stats', { headers: MGMT_AUTH });
    expect(res.status).toBe(200);
    const body = (await res.json()) as StatsBody;
    expect(body.tenants.total).toBe(0);
    expect(body.tenants.totalCreditsCents).toBe(0);
    expect(body.tenants.avgCreditsCents).toBe(0);
    expect(body.tenants.maxCreditsCents).toBe(0);
    expect(body.tenants.minCreditsCents).toBe(0);
    expect(body.transactions.total).toBe(0);
    expect(body.transactions.totalAddedCents).toBe(0);
    expect(body.transactions.totalRemovedCents).toBe(0);

    const emptyLeaderboard = await emptyApp.request('/api/management/leaderboard', { headers: MGMT_AUTH });
    expect(emptyLeaderboard.status).toBe(200);
    const lb = (await emptyLeaderboard.json()) as LeaderboardBody;
    expect(lb.leaderboard).toEqual([]);
    expect(lb.total).toBe(0);
  });
});
