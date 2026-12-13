/**
 * Tenant wallet routes (modules/tenants/routes/wallet.ts):
 * - GET    /tenants/:tenantId/wallet               -> { balanceCents, paymentsEnabled, handle }
 * - GET    /tenants/:tenantId/wallet/transactions  -> { items, meta } (paginated)
 * - POST   /tenants/:tenantId/wallet/transfer      -> { ok, balanceCents } / error envelopes
 *
 * Hermetic: a fake Pterodactyl panel is served via Bun.serve (registration
 * creates a tenant user on the panel). Credits are granted through the
 * management API (POST /api/management/add) so everything stays on the HTTP
 * surface of a single in-memory app instance.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { makeTestApp } from './helpers';

const MGMT_KEY = 'test-wallet-mgmt-key';

interface WalletOverview {
  balanceCents: number;
  paymentsEnabled: boolean;
  handle: string | null;
}

interface WalletTxItem {
  id: string;
  tenantId: string;
  amountCents: number;
  type: string;
  counterpartyTenantId: string | null;
  counterpartyHandle: string | null;
  description: string | null;
  createdAt: string;
}

interface PageMeta {
  page: number;
  pageSize: number;
  total?: number;
  nextPage?: number | null;
  prevPage?: number | null;
}

interface WalletTxPage {
  items: WalletTxItem[];
  meta: PageMeta;
}

let fetcher: (request: Request) => Promise<Response>;
let panel: ReturnType<typeof Bun.serve>;

beforeAll(async () => {
  let nextPanelUserId = 1;
  // Fake Pterodactyl panel: registration POSTs /api/application/users to
  // create the tenant's panel account; the startup egg-sync job lists nests.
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
      if (req.method === 'GET' && url.pathname.startsWith('/api/application/nests')) {
        return Response.json({ data: [] });
      }
      // Startup reconcile job lists panel servers; none exist in these tests.
      if (req.method === 'GET' && url.pathname === '/api/application/servers') {
        return Response.json({ data: [] });
      }
      return Response.json({ error: 'Unhandled fake panel path', path: url.pathname }, { status: 404 });
    },
  });

  const { app } = await makeTestApp({
    pterodactyl: {
      url: `http://127.0.0.1:${panel.port}`,
      apiKey: 'fake-app-key',
      clientKey: 'fake-client-key',
    },
    api: { management: { apiKey: MGMT_KEY } },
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
  // 3-20 chars of [a-z0-9._] per validateHandle
  return `w${(handleSeq++).toString(36)}h${Math.random().toString(36).slice(2, 8)}`;
}

async function registerUser(): Promise<{ token: string }> {
  const email = `wallet_${Math.random().toString(36).slice(2)}@test.com`;
  const username = `wal_${Math.random().toString(36).slice(2, 8)}`;
  const res = await fetcher(request('/auth/register', { body: { email, username, password: 'P@ssw0rd123' } }));
  expect(res.status).toBe(201);
  const json = (await res.json()) as { token: string };
  expect(json.token).toBeTruthy();
  return { token: json.token };
}

async function getDefaultTenant(token: string): Promise<string> {
  const res = await fetcher(request('/tenants', { token }));
  expect(res.status).toBe(200);
  const json = (await res.json()) as { items: Array<{ id: string }> };
  expect(json.items?.[0]?.id).toBeTruthy();
  return json.items[0].id;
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
  const json = (await res.json()) as { ok: boolean; paymentsEnabled: boolean; handle: string | null };
  expect(json.ok).toBe(true);
  expect(json.handle).toBe(handle);
}

async function addCredits(tenantId: string, creditsCents: number, reason?: string): Promise<void> {
  const res = await fetcher(
    request('/api/management/add', {
      method: 'POST',
      token: MGMT_KEY,
      body: { identifier: tenantId, creditsCents, reason: reason ?? 'test top-up' },
    }),
  );
  expect(res.status).toBe(200);
  const json = (await res.json()) as { success: boolean };
  expect(json.success).toBe(true);
}

async function getWallet(token: string, tenantId: string): Promise<WalletOverview> {
  const res = await fetcher(request(`/tenants/${tenantId}/wallet`, { token }));
  expect(res.status).toBe(200);
  return (await res.json()) as WalletOverview;
}

async function getTransactions(token: string, tenantId: string, query = ''): Promise<WalletTxPage> {
  const res = await fetcher(request(`/tenants/${tenantId}/wallet/transactions${query}`, { token }));
  expect(res.status).toBe(200);
  return (await res.json()) as WalletTxPage;
}

async function transfer(
  token: string,
  tenantId: string,
  body: { to?: string; amountCents?: number | string },
): Promise<Response> {
  return fetcher(request(`/tenants/${tenantId}/wallet/transfer`, { method: 'POST', token, body }));
}

/** Register a user with payments enabled on their default tenant. */
async function makeWalletUser(creditsCents = 0): Promise<{ token: string; tenantId: string; handle: string }> {
  const { token } = await registerUser();
  const tenantId = await getDefaultTenant(token);
  const handle = uniqueHandle();
  await enablePayments(token, tenantId, handle);
  if (creditsCents > 0) await addCredits(tenantId, creditsCents);
  return { token, tenantId, handle };
}

describe('GET /tenants/:tenantId/wallet', () => {
  test('fresh tenant: zero balance, payments disabled, null handle', async () => {
    const { token } = await registerUser();
    const tenantId = await getDefaultTenant(token);
    const wallet = await getWallet(token, tenantId);
    expect(wallet).toEqual({ balanceCents: 0, paymentsEnabled: false, handle: null });
  });

  test('reflects configured handle and exact balance', async () => {
    const { token, tenantId, handle } = await makeWalletUser();
    await addCredits(tenantId, 1234);
    const wallet = await getWallet(token, tenantId);
    expect(wallet.balanceCents).toBe(1234);
    expect(wallet.paymentsEnabled).toBe(true);
    expect(wallet.handle).toBe(handle);
  });

  test('requires authentication', async () => {
    const { token } = await registerUser();
    const tenantId = await getDefaultTenant(token);
    const res = await fetcher(request(`/tenants/${tenantId}/wallet`));
    expect(res.status).toBe(401);
    expect(((await res.json()) as { error: string }).error).toBe('Unauthorized');
  });
});

describe('GET /tenants/:tenantId/wallet/transactions', () => {
  test('empty history: items [] with full meta', async () => {
    const { token } = await registerUser();
    const tenantId = await getDefaultTenant(token);
    const page = await getTransactions(token, tenantId);
    expect(page.items).toEqual([]);
    expect(page.meta).toEqual({ page: 1, pageSize: 20, total: 0, prevPage: null, nextPage: null });
  });

  test('meta math across pages for 5 transactions with pageSize=2', async () => {
    const { token } = await registerUser();
    const tenantId = await getDefaultTenant(token);
    for (let i = 1; i <= 5; i++) await addCredits(tenantId, i * 100, `top-up ${i}`);

    const all = await getTransactions(token, tenantId);
    expect(all.items.length).toBe(5);
    expect(all.meta).toEqual({ page: 1, pageSize: 20, total: 5, prevPage: null, nextPage: null });

    const p1 = await getTransactions(token, tenantId, '?page=1&pageSize=2');
    expect(p1.items.length).toBe(2);
    expect(p1.meta).toEqual({ page: 1, pageSize: 2, total: 5, prevPage: null, nextPage: 2 });

    const p2 = await getTransactions(token, tenantId, '?page=2&pageSize=2');
    expect(p2.items.length).toBe(2);
    expect(p2.meta).toEqual({ page: 2, pageSize: 2, total: 5, prevPage: 1, nextPage: 3 });

    const p3 = await getTransactions(token, tenantId, '?page=3&pageSize=2');
    expect(p3.items.length).toBe(1);
    expect(p3.meta).toEqual({ page: 3, pageSize: 2, total: 5, prevPage: 2, nextPage: null });

    // Pages are disjoint and cover all 5 rows exactly once
    const ids = [...p1.items, ...p2.items, ...p3.items].map((i) => i.id);
    expect(new Set(ids).size).toBe(5);
  });

  test('page beyond range returns empty items but keeps meta math', async () => {
    const { token } = await registerUser();
    const tenantId = await getDefaultTenant(token);
    await addCredits(tenantId, 100);
    const page = await getTransactions(token, tenantId, '?page=9&pageSize=2');
    expect(page.items).toEqual([]);
    expect(page.meta).toEqual({ page: 9, pageSize: 2, total: 1, prevPage: 8, nextPage: null });
  });

  test('clamps: non-numeric, zero, negative, oversized and fractional params', async () => {
    const { token } = await registerUser();
    const tenantId = await getDefaultTenant(token);
    for (let i = 0; i < 5; i++) await addCredits(tenantId, 100);

    // ?page=abc -> default page 1; ?pageSize=abc -> default 20
    const nonNumeric = await getTransactions(token, tenantId, '?page=abc&pageSize=abc');
    expect(nonNumeric.meta.page).toBe(1);
    expect(nonNumeric.meta.pageSize).toBe(20);
    expect(nonNumeric.items.length).toBe(5);

    // zero -> defaults
    const zeros = await getTransactions(token, tenantId, '?page=0&pageSize=0');
    expect(zeros.meta.page).toBe(1);
    expect(zeros.meta.pageSize).toBe(20);

    // negative -> defaults
    const negatives = await getTransactions(token, tenantId, '?page=-2&pageSize=-5');
    expect(negatives.meta.page).toBe(1);
    expect(negatives.meta.pageSize).toBe(20);

    // pageSize is capped at 100
    const oversized = await getTransactions(token, tenantId, '?pageSize=500');
    expect(oversized.meta.pageSize).toBe(100);
    expect(oversized.meta.page).toBe(1);

    // fractional values are truncated toward zero
    const fractional = await getTransactions(token, tenantId, '?page=2.9&pageSize=2');
    expect(fractional.meta.page).toBe(2);
    expect(fractional.meta.pageSize).toBe(2);
    expect(fractional.items.length).toBe(2);
  });

  test('items carry the documented envelope with ISO createdAt', async () => {
    const { token } = await registerUser();
    const tenantId = await getDefaultTenant(token);
    await addCredits(tenantId, 777, 'envelope check');
    const page = await getTransactions(token, tenantId);
    expect(page.items.length).toBe(1);
    const row = page.items[0];
    expect(typeof row.id).toBe('string');
    expect(row.tenantId).toBe(tenantId);
    expect(Number(row.amountCents)).toBe(777);
    expect(row.type).toBe('adjustment');
    expect(row.counterpartyTenantId).toBeNull();
    expect(row.counterpartyHandle).toBeNull();
    expect(row.description).toBe('envelope check');
    // Full ISO-8601 UTC timestamp, round-trippable
    expect(new Date(row.createdAt).toISOString()).toBe(row.createdAt);
  });
});

describe('POST /tenants/:tenantId/wallet/transfer', () => {
  test('happy path: moves exact cents and writes both ledger rows', async () => {
    const sender = await makeWalletUser(1000);
    const recipient = await makeWalletUser();

    // '@' prefix + uppercase exercise handle normalization
    const res = await transfer(sender.token, sender.tenantId, {
      to: `@${recipient.handle.toUpperCase()}`,
      amountCents: 250,
    });
    expect(res.status).toBe(200);
    const json = (await res.json()) as { ok: boolean; balanceCents: number };
    expect(json.ok).toBe(true);
    expect(json.balanceCents).toBe(750);

    const senderWallet = await getWallet(sender.token, sender.tenantId);
    expect(senderWallet.balanceCents).toBe(750);
    const recipientWallet = await getWallet(recipient.token, recipient.tenantId);
    expect(recipientWallet.balanceCents).toBe(250);

    // Outgoing row on the sender's ledger
    const senderTx = await getTransactions(sender.token, sender.tenantId);
    const out = senderTx.items.find((i) => i.type === 'transfer');
    expect(out).toBeDefined();
    expect(Number(out!.amountCents)).toBe(-250);
    expect(out!.counterpartyTenantId).toBe(recipient.tenantId);
    expect(out!.counterpartyHandle).toBe(recipient.handle);
    expect(out!.description).toBe(`Transfer to @${recipient.handle}`);
    expect(new Date(out!.createdAt).toISOString()).toBe(out!.createdAt);

    // Incoming row on the recipient's ledger
    const recipientTx = await getTransactions(recipient.token, recipient.tenantId);
    expect(recipientTx.meta.total).toBe(1);
    const incoming = recipientTx.items[0];
    expect(Number(incoming.amountCents)).toBe(250);
    expect(incoming.type).toBe('transfer');
    expect(incoming.counterpartyTenantId).toBe(sender.tenantId);
    expect(incoming.counterpartyHandle).toBe(sender.handle);
    expect(incoming.description).toBe(`Transfer from @${sender.handle}`);
    expect(new Date(incoming.createdAt).toISOString()).toBe(incoming.createdAt);
  });

  test('insufficient balance: 400, balances unchanged, no ledger rows written', async () => {
    const sender = await makeWalletUser(100);
    const recipient = await makeWalletUser();

    const res = await transfer(sender.token, sender.tenantId, { to: recipient.handle, amountCents: 250 });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe('Insufficient balance');

    expect((await getWallet(sender.token, sender.tenantId)).balanceCents).toBe(100);
    expect((await getWallet(recipient.token, recipient.tenantId)).balanceCents).toBe(0);

    // Only the management top-up adjustment exists on the sender; nothing on the recipient
    const senderTx = await getTransactions(sender.token, sender.tenantId);
    expect(senderTx.meta.total).toBe(1);
    expect(senderTx.items[0].type).toBe('adjustment');
    const recipientTx = await getTransactions(recipient.token, recipient.tenantId);
    expect(recipientTx.meta.total).toBe(0);
  });

  test('zero, negative, NaN and missing amounts are rejected', async () => {
    const sender = await makeWalletUser(500);
    const recipient = await makeWalletUser();

    const badAmounts: Array<number | string | undefined> = [0, -50, 'not-a-number', undefined];
    for (const amountCents of badAmounts) {
      const res = await transfer(sender.token, sender.tenantId, { to: recipient.handle, amountCents });
      expect(res.status).toBe(400);
      expect(((await res.json()) as { error: string }).error).toBeString();
    }

    // missing `to` is also rejected
    const noTo = await transfer(sender.token, sender.tenantId, { amountCents: 100 });
    expect(noTo.status).toBe(400);
    expect(((await noTo.json()) as { error: string }).error).toBeString();

    // nothing moved, no ledger rows beyond the top-up
    expect((await getWallet(sender.token, sender.tenantId)).balanceCents).toBe(500);
    expect((await getWallet(recipient.token, recipient.tenantId)).balanceCents).toBe(0);
    expect((await getTransactions(sender.token, sender.tenantId)).meta.total).toBe(1);
  });

  test('fractional cents are rejected without changing either wallet', async () => {
    const sender = await makeWalletUser(500);
    const recipient = await makeWalletUser();
    for (const amountCents of [100.9, 0.9]) {
      const res = await transfer(sender.token, sender.tenantId, { to: recipient.handle, amountCents });
      expect(res.status).toBe(400);
    }
    expect((await getWallet(sender.token, sender.tenantId)).balanceCents).toBe(500);
    expect((await getWallet(recipient.token, recipient.tenantId)).balanceCents).toBe(0);
  });

  test('transfer to own handle is rejected', async () => {
    const sender = await makeWalletUser(500);
    const res = await transfer(sender.token, sender.tenantId, { to: `@${sender.handle}`, amountCents: 100 });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe('Cannot transfer to yourself');
    expect((await getWallet(sender.token, sender.tenantId)).balanceCents).toBe(500);
  });

  test('unknown recipient handle returns 404', async () => {
    const sender = await makeWalletUser(500);
    const res = await transfer(sender.token, sender.tenantId, { to: 'no.such.handle', amountCents: 100 });
    expect(res.status).toBe(404);
    expect(((await res.json()) as { error: string }).error).toBe('Recipient not found');
    expect((await getWallet(sender.token, sender.tenantId)).balanceCents).toBe(500);
  });

  test('recipient with payments disabled cannot receive', async () => {
    const sender = await makeWalletUser(500);
    // Recipient sets a handle but turns payments back off
    const recipient = await makeWalletUser();
    const off = await fetcher(
      request(`/tenants/${recipient.tenantId}/wallet/settings`, {
        method: 'PATCH',
        token: recipient.token,
        body: { paymentsEnabled: false },
      }),
    );
    expect(off.status).toBe(200);

    const res = await transfer(sender.token, sender.tenantId, { to: recipient.handle, amountCents: 100 });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe('Recipient cannot receive payments');
    expect((await getWallet(sender.token, sender.tenantId)).balanceCents).toBe(500);
  });

  test('sender with payments disabled cannot send', async () => {
    const { token } = await registerUser();
    const tenantId = await getDefaultTenant(token);
    await addCredits(tenantId, 500);
    const recipient = await makeWalletUser();

    const res = await transfer(token, tenantId, { to: recipient.handle, amountCents: 100 });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe('Payments are disabled for this tenant');
    expect((await getWallet(token, tenantId)).balanceCents).toBe(500);
  });
});
