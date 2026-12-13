/**
 * Money-movement races: concurrent requests fired with Promise.all through
 * the public HTTP surface must never double-spend.
 *
 * sqlite serializes writes, so true interleaving is limited; each test
 * asserts the invariant (single debit/credit, ledger sums to balance) rather
 * than which racing request wins.
 *
 * Hermetic: fake Pterodactyl panel on a loopback port (registration creates
 * a tenant panel user), sqlite :memory:, unique redis namespace; tenants are
 * funded via the management API (POST /api/management/add).
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { makeTestApp } from './helpers';
import { DAILY_REWARD_CENTS } from '../lib/rewards/constants';

const MGMT_KEY = 'money-races-management-key';
// serverSlot = 100 cents makes race arithmetic exact: two 1-slot purchases
// cost 200 against a 150-cent balance.
const PRICES = { memoryMb: 2, diskMb: 1, cpuPercent: 3, serverSlot: 100 } as const;

interface WalletOverview {
  balanceCents: number;
  paymentsEnabled: boolean;
  handle: string | null;
}

interface WalletTxItem {
  id: string;
  amountCents: number;
  type: string;
  description: string | null;
}

interface ErrorBody {
  error: string;
}

interface PurchaseResponse {
  ok: boolean;
  balanceCents: number;
  extras: { memoryMb: number; diskMb: number; cpuPercent: number; serverSlots: number };
}

let panel: ReturnType<typeof Bun.serve>;
let fetcher: (request: Request) => Promise<Response>;

beforeAll(async () => {
  let nextPanelUserId = 1;
  panel = Bun.serve({
    port: 0,
    fetch(req: Request): Response {
      const url = new URL(req.url);
      if (req.method === 'POST' && url.pathname === '/api/application/users') {
        return Response.json({ object: 'user', attributes: { id: nextPanelUserId++ } }, { status: 201 });
      }
      if (req.method === 'DELETE' && /^\/api\/application\/users\/\d+$/.test(url.pathname)) {
        return new Response(null, { status: 204 });
      }
      // Startup egg-sync / reconcile jobs list nests and servers; none exist.
      if (req.method === 'GET') {
        return Response.json({ data: [] });
      }
      return Response.json({ error: 'Unhandled fake panel path', path: url.pathname }, { status: 501 });
    },
  });

  const { app } = await makeTestApp({
    pterodactyl: {
      url: `http://127.0.0.1:${panel.port}`,
      apiKey: 'fake-app-key',
      clientKey: 'fake-client-key',
    },
    api: { management: { apiKey: MGMT_KEY } },
    store: { prices: { ...PRICES } },
  });
  fetcher = (incoming: Request) => Promise.resolve(app.fetch(incoming));
});

afterAll(() => {
  panel.stop(true);
});

function request(path: string, opts: { method?: string; token?: string; body?: unknown } = {}): Request {
  const headers: Record<string, string> = {};
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  let body: string | undefined;
  if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opts.body);
  }
  return new Request(`http://test${path}`, {
    method: opts.method ?? (body !== undefined ? 'POST' : 'GET'),
    headers,
    body,
  });
}

let handleSeq = 0;
function uniqueHandle(): string {
  return `mr${(handleSeq++).toString(36)}x${Math.random().toString(36).slice(2, 8)}`;
}

async function registerUser(): Promise<{ token: string }> {
  const email = `races_${Math.random().toString(36).slice(2)}@test.com`;
  const username = `rac_${Math.random().toString(36).slice(2, 10)}`;
  const res = await fetcher(request('/auth/register', { body: { email, username, password: 'P@ssw0rd123' } }));
  expect(res.status).toBe(201);
  const json = (await res.json()) as { token: string };
  expect(json.token).toBeTruthy();
  return { token: json.token };
}

async function defaultTenantId(token: string): Promise<string> {
  const res = await fetcher(request('/tenants', { token }));
  expect(res.status).toBe(200);
  const json = (await res.json()) as { items: Array<{ id: string }> };
  expect(json.items[0]?.id).toBeTruthy();
  return json.items[0].id;
}

async function addCredits(tenantId: string, creditsCents: number): Promise<void> {
  const res = await fetcher(
    request('/api/management/add', {
      method: 'POST',
      token: MGMT_KEY,
      body: { identifier: tenantId, creditsCents, reason: 'race test top-up' },
    }),
  );
  expect(res.status).toBe(200);
  expect(((await res.json()) as { success: boolean }).success).toBe(true);
}

async function enablePayments(token: string, tenantId: string, handle: string): Promise<void> {
  const res = await fetcher(
    request(`/tenants/${tenantId}/wallet/settings`, {
      method: 'PATCH',
      token,
      body: { paymentsEnabled: true, handle },
    }),
  );
  expect(res.status).toBe(200);
}

async function getBalance(token: string, tenantId: string): Promise<number> {
  const res = await fetcher(request(`/tenants/${tenantId}/wallet`, { token }));
  expect(res.status).toBe(200);
  return ((await res.json()) as WalletOverview).balanceCents;
}

async function getTransactions(token: string, tenantId: string): Promise<WalletTxItem[]> {
  const res = await fetcher(request(`/tenants/${tenantId}/wallet/transactions?pageSize=100`, { token }));
  expect(res.status).toBe(200);
  const json = (await res.json()) as { items: WalletTxItem[] };
  return json.items;
}

function sumAmounts(items: WalletTxItem[]): number {
  return items.reduce((sum, item) => sum + Number(item.amountCents), 0);
}

async function makeWalletUser(creditsCents: number): Promise<{ token: string; tenantId: string; handle: string }> {
  const { token } = await registerUser();
  const tenantId = await defaultTenantId(token);
  const handle = uniqueHandle();
  await enablePayments(token, tenantId, handle);
  if (creditsCents > 0) await addCredits(tenantId, creditsCents);
  return { token, tenantId, handle };
}

function transferRequest(token: string, tenantId: string, to: string, amountCents: number): Promise<Response> {
  return fetcher(request(`/tenants/${tenantId}/wallet/transfer`, { method: 'POST', token, body: { to, amountCents } }));
}

describe('parallel wallet transfers exceeding balance', () => {
  test('exactly one transfer debits; both ledgers sum to their balances', async () => {
    const sender = await makeWalletUser(300);
    const recipient = await makeWalletUser(0);

    const responses = await Promise.all([
      transferRequest(sender.token, sender.tenantId, recipient.handle, 200),
      transferRequest(sender.token, sender.tenantId, recipient.handle, 200),
    ]);

    const successes = responses.filter((r) => r.status === 200);
    const failures = responses.filter((r) => r.status === 400);
    expect(successes.length).toBe(1);
    expect(failures.length).toBe(1);
    expect(((await failures[0].json()) as ErrorBody).error).toBe('Insufficient balance');

    const senderBalance = await getBalance(sender.token, sender.tenantId);
    const recipientBalance = await getBalance(recipient.token, recipient.tenantId);
    expect(senderBalance).toBe(100);
    expect(recipientBalance).toBe(200);

    const senderTxs = await getTransactions(sender.token, sender.tenantId);
    const outgoing = senderTxs.filter((t) => t.type === 'transfer');
    expect(outgoing.length).toBe(1);
    expect(Number(outgoing[0].amountCents)).toBe(-200);

    const recipientTxs = await getTransactions(recipient.token, recipient.tenantId);
    const incoming = recipientTxs.filter((t) => t.type === 'transfer');
    expect(incoming.length).toBe(1);
    expect(Number(incoming[0].amountCents)).toBe(200);

    expect(sumAmounts(senderTxs)).toBe(senderBalance);
    expect(sumAmounts(recipientTxs)).toBe(recipientBalance);
  });
});

describe('parallel store purchases exceeding balance', () => {
  test('exactly one purchase debits; extras granted once and ledger is consistent', async () => {
    const { token } = await registerUser();
    const tenantId = await defaultTenantId(token);
    await addCredits(tenantId, 150);

    const buy = (): Promise<Response> =>
      fetcher(request(`/tenants/${tenantId}/store/purchase`, { method: 'POST', token, body: { serverSlots: 1 } }));
    const responses = await Promise.all([buy(), buy()]);

    const successes = responses.filter((r) => r.status === 200);
    const failures = responses.filter((r) => r.status === 400);
    expect(successes.length).toBe(1);
    expect(failures.length).toBe(1);
    expect(((await failures[0].json()) as ErrorBody).error).toBe('Insufficient balance');

    const winner = (await successes[0].json()) as PurchaseResponse;
    expect(winner.ok).toBe(true);
    expect(winner.balanceCents).toBe(50);
    expect(Number(winner.extras.serverSlots)).toBe(1);

    const balance = await getBalance(token, tenantId);
    expect(balance).toBe(50);

    const txs = await getTransactions(token, tenantId);
    const purchases = txs.filter((t) => t.description === 'Resources purchase');
    expect(purchases.length).toBe(1);
    expect(Number(purchases[0].amountCents)).toBe(-PRICES.serverSlot);
    expect(sumAmounts(txs)).toBe(balance);
  });
});

describe('parallel daily-reward claims', () => {
  test('exactly one claim credits; reward minted once and ledger is consistent', async () => {
    const { token } = await registerUser();
    const tenantId = await defaultTenantId(token);
    expect(await getBalance(token, tenantId)).toBe(0);

    const claim = (): Promise<Response> =>
      fetcher(request(`/tenants/${tenantId}/rewards/claim`, { method: 'POST', token }));
    const responses = await Promise.all([claim(), claim()]);

    const successes = responses.filter((r) => r.status === 200);
    const failures = responses.filter((r) => r.status === 400);
    expect(successes.length).toBe(1);
    expect(failures.length).toBe(1);
    expect(((await failures[0].json()) as ErrorBody).error).toBe('Already claimed today');

    const winner = (await successes[0].json()) as { ok: boolean; totalRewardCents: number };
    expect(winner.ok).toBe(true);
    expect(winner.totalRewardCents).toBe(DAILY_REWARD_CENTS);

    const balance = await getBalance(token, tenantId);
    expect(balance).toBe(DAILY_REWARD_CENTS);

    const txs = await getTransactions(token, tenantId);
    expect(txs.filter((t) => t.description === 'Daily reward').length).toBe(1);
    expect(txs.filter((t) => (t.description ?? '').startsWith('Streak bonus')).length).toBe(0);
    expect(sumAmounts(txs)).toBe(balance);
  });
});
