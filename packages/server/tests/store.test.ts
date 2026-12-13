/**
 * Store module tests (modules/store/index.ts)
 *
 * Hermetic: boots the app against a fake Pterodactyl panel served by
 * Bun.serve on an ephemeral port (registration creates a tenant panel user),
 * sqlite :memory:, and a unique redis namespace (via makeTestApp).
 *
 * Tenants are funded through the management API (config api.management.apiKey
 * is overridden for this app) so every assertion runs through the public HTTP
 * surface only.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { makeTestApp } from './helpers';

const MGMT_KEY = 'store-tests-management-key';

// Deliberately different from the config.yml/built-in defaults so the prices
// endpoint test proves config.store.prices is actually consulted.
const PRICES = { memoryMb: 2, diskMb: 1, cpuPercent: 3, serverSlot: 500 } as const;

interface RegisterResponse {
  token: string;
}
interface TenantsListResponse {
  items: Array<{ id: string }>;
}
interface PricesResponse {
  prices: { memoryMb: number; diskMb: number; cpuPercent: number; serverSlot: number };
}
interface ExtrasShape {
  memoryMb: number;
  diskMb: number;
  cpuPercent: number;
  serverSlots: number;
}
interface PurchaseResponse {
  ok: boolean;
  balanceCents: number;
  extras: ExtrasShape;
}
interface ResourcesResponse {
  extra: ExtrasShape;
}
interface WalletResponse {
  balanceCents: number;
}
interface TransactionsResponse {
  items: Array<{ amountCents: number; type: string; description: string | null }>;
}
interface ErrorResponse {
  error: string;
}
interface ManagementAddResponse {
  success: boolean;
  newBalance: number;
}

let panel: ReturnType<typeof Bun.serve>;
let fetcher: (request: Request) => Promise<Response>;
let nextPteroUserId = 1;

beforeAll(async () => {
  // Minimal fake Pterodactyl panel: registration POSTs an application user;
  // the startup egg-sync job GETs nests (empty is fine for these tests).
  panel = Bun.serve({
    port: 0,
    fetch(req) {
      const url = new URL(req.url);
      if (req.method === 'POST' && url.pathname === '/api/application/users') {
        return Response.json({ object: 'user', attributes: { id: nextPteroUserId++ } }, { status: 201 });
      }
      if (req.method === 'DELETE') {
        return new Response(null, { status: 204 });
      }
      if (req.method === 'GET') {
        return Response.json({ data: [] });
      }
      return Response.json({ error: `Unhandled fake panel request: ${req.method} ${url.pathname}` }, { status: 501 });
    },
  });

  const { app } = await makeTestApp({
    pterodactyl: {
      url: `http://127.0.0.1:${panel.port}`,
      apiKey: 'test-app-key',
      clientKey: 'test-client-key',
    },
    store: { prices: { ...PRICES } },
    api: { management: { apiKey: MGMT_KEY } },
  });
  fetcher = (request: Request) => Promise.resolve(app.fetch(request));
});

afterAll(() => {
  panel.stop(true);
});

function jsonRequest(path: string, method: string, token: string | null, body?: unknown): Request {
  const headers: Record<string, string> = {};
  if (token) headers['Authorization'] = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  return new Request(`http://test${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function registerUser(): Promise<string> {
  const suffix = Math.random().toString(36).slice(2, 10);
  const res = await fetcher(
    jsonRequest('/auth/register', 'POST', null, {
      email: `store_${suffix}@test.com`,
      username: `store_${suffix}`,
      password: 'P@ssw0rd123',
    }),
  );
  expect(res.status).toBe(201);
  const json = (await res.json()) as RegisterResponse;
  expect(json.token).toBeTruthy();
  return json.token;
}

async function defaultTenantId(token: string): Promise<string> {
  const res = await fetcher(jsonRequest('/tenants', 'GET', token));
  expect(res.status).toBe(200);
  const json = (await res.json()) as TenantsListResponse;
  expect(json.items[0]?.id).toBeTruthy();
  return json.items[0].id;
}

async function fundTenant(tenantId: string, creditsCents: number): Promise<void> {
  const res = await fetcher(
    jsonRequest('/api/management/add', 'POST', MGMT_KEY, {
      identifier: tenantId,
      creditsCents,
      reason: 'store test funding',
    }),
  );
  expect(res.status).toBe(200);
  const json = (await res.json()) as ManagementAddResponse;
  expect(json.success).toBe(true);
}

async function newFundedTenant(creditsCents: number): Promise<{ token: string; tenantId: string }> {
  const token = await registerUser();
  const tenantId = await defaultTenantId(token);
  if (creditsCents > 0) await fundTenant(tenantId, creditsCents);
  return { token, tenantId };
}

async function purchase(token: string, tenantId: string, body: unknown): Promise<Response> {
  return fetcher(jsonRequest(`/tenants/${tenantId}/store/purchase`, 'POST', token, body));
}

async function getBalance(token: string, tenantId: string): Promise<number> {
  const res = await fetcher(jsonRequest(`/tenants/${tenantId}/wallet`, 'GET', token));
  expect(res.status).toBe(200);
  const json = (await res.json()) as WalletResponse;
  return json.balanceCents;
}

async function getExtras(token: string, tenantId: string): Promise<ExtrasShape> {
  const res = await fetcher(jsonRequest(`/tenants/${tenantId}/resources`, 'GET', token));
  expect(res.status).toBe(200);
  const json = (await res.json()) as ResourcesResponse;
  return json.extra;
}

describe('Store prices', () => {
  test('GET /tenants/:id/store/prices reflects config.store.prices', async () => {
    const { token, tenantId } = await newFundedTenant(0);
    const res = await fetcher(jsonRequest(`/tenants/${tenantId}/store/prices`, 'GET', token));
    expect(res.status).toBe(200);
    const json = (await res.json()) as PricesResponse;
    expect(json.prices).toEqual({
      memoryMb: PRICES.memoryMb,
      diskMb: PRICES.diskMb,
      cpuPercent: PRICES.cpuPercent,
      serverSlot: PRICES.serverSlot,
    });
  });

  test('prices endpoint requires a tenant member', async () => {
    const { token, tenantId } = await newFundedTenant(0);

    // No token at all
    const anon = await fetcher(jsonRequest(`/tenants/${tenantId}/store/prices`, 'GET', null));
    expect(anon.status).toBe(403);

    // Authenticated, but not a member of this tenant
    const otherToken = await registerUser();
    const outsider = await fetcher(jsonRequest(`/tenants/${tenantId}/store/prices`, 'GET', otherToken));
    expect(outsider.status).toBe(403);

    // Sanity: the member still gets through
    const member = await fetcher(jsonRequest(`/tenants/${tenantId}/store/prices`, 'GET', token));
    expect(member.status).toBe(200);
  });
});

describe('Store purchase', () => {
  test('rejects a stale confirmed price without charging or granting resources', async () => {
    const { token, tenantId } = await newFundedTenant(10_000);
    const before = await getBalance(token, tenantId);
    const extras = await getExtras(token, tenantId);
    const response = await purchase(token, tenantId, { memoryMb: 128, expectedCostCents: 1 });
    expect(response.status).toBe(409);
    expect(await getBalance(token, tenantId)).toBe(before);
    expect(await getExtras(token, tenantId)).toEqual(extras);
    const accepted = await purchase(token, tenantId, { memoryMb: 128, expectedCostCents: 128 * PRICES.memoryMb });
    expect(accepted.status).toBe(200);
    expect(await getBalance(token, tenantId)).toBe(before - 128 * PRICES.memoryMb);
  });
  test('happy path debits exact cost and grants extras', async () => {
    const { token, tenantId } = await newFundedTenant(10_000);

    // cost = 1024*2 + 100*1 + 50*3 + 2*500 = 2048 + 100 + 150 + 1000 = 3298
    const res = await purchase(token, tenantId, {
      memoryMb: 1024,
      diskMb: 100,
      cpuPercent: 50,
      serverSlots: 2,
    });
    expect(res.status).toBe(200);
    const json = (await res.json()) as PurchaseResponse;
    expect(json.ok).toBe(true);
    expect(json.balanceCents).toBe(10_000 - 3298);
    expect(json.extras).toEqual({ memoryMb: 1024, diskMb: 100, cpuPercent: 50, serverSlots: 2 });

    // Observable through the tenant resources endpoint
    const extras = await getExtras(token, tenantId);
    expect(extras).toEqual({ memoryMb: 1024, diskMb: 100, cpuPercent: 50, serverSlots: 2 });

    // And through the wallet: exact debit, recorded as a transaction
    expect(await getBalance(token, tenantId)).toBe(6702);
    const txRes = await fetcher(jsonRequest(`/tenants/${tenantId}/wallet/transactions`, 'GET', token));
    expect(txRes.status).toBe(200);
    const txJson = (await txRes.json()) as TransactionsResponse;
    const purchaseTx = txJson.items.find((t) => t.description === 'Resources purchase');
    expect(purchaseTx).toBeDefined();
    expect(purchaseTx?.amountCents).toBe(-3298);
  });

  test('single-resource purchase only grants that resource', async () => {
    const { token, tenantId } = await newFundedTenant(1_000);

    const res = await purchase(token, tenantId, { serverSlots: 1 });
    expect(res.status).toBe(200);
    const json = (await res.json()) as PurchaseResponse;
    expect(json.balanceCents).toBe(500);
    expect(json.extras).toEqual({ memoryMb: 0, diskMb: 0, cpuPercent: 0, serverSlots: 1 });

    const extras = await getExtras(token, tenantId);
    expect(extras).toEqual({ memoryMb: 0, diskMb: 0, cpuPercent: 0, serverSlots: 1 });
  });

  test('insufficient balance returns 400 and leaves balance and extras unchanged', async () => {
    const { token, tenantId } = await newFundedTenant(100);

    // cost = 1024 * 2 = 2048 > 100
    const res = await purchase(token, tenantId, { memoryMb: 1024 });
    expect(res.status).toBe(400);
    const json = (await res.json()) as ErrorResponse;
    expect(json.error).toBe('Insufficient balance');

    expect(await getBalance(token, tenantId)).toBe(100);
    expect(await getExtras(token, tenantId)).toEqual({
      memoryMb: 0,
      diskMb: 0,
      cpuPercent: 0,
      serverSlots: 0,
    });
  });

  test('second sequential purchase exceeding remaining balance fails atomically', async () => {
    const { token, tenantId } = await newFundedTenant(800);

    // First slot: 500, succeeds. 300 left.
    const first = await purchase(token, tenantId, { serverSlots: 1 });
    expect(first.status).toBe(200);
    const firstJson = (await first.json()) as PurchaseResponse;
    expect(firstJson.balanceCents).toBe(300);

    // Second slot: 500 > 300, must fail without debiting or granting anything.
    const second = await purchase(token, tenantId, { serverSlots: 1 });
    expect(second.status).toBe(400);
    const secondJson = (await second.json()) as ErrorResponse;
    expect(secondJson.error).toBe('Insufficient balance');

    expect(await getBalance(token, tenantId)).toBe(300);
    expect(await getExtras(token, tenantId)).toEqual({
      memoryMb: 0,
      diskMb: 0,
      cpuPercent: 0,
      serverSlots: 1,
    });
  });

  test('purchase requires a tenant member', async () => {
    const { tenantId } = await newFundedTenant(1_000);

    const anon = await purchase('', tenantId, { serverSlots: 1 });
    expect(anon.status).toBe(403);

    const outsiderToken = await registerUser();
    const outsider = await purchase(outsiderToken, tenantId, { serverSlots: 1 });
    expect(outsider.status).toBe(403);
  });
});

describe('Store purchase quantity validation', () => {
  test('rejects empty, all-zero, negative, and sub-1 fractional quantities', async () => {
    const { token, tenantId } = await newFundedTenant(1_000);

    // Empty body
    const empty = await purchase(token, tenantId, {});
    expect(empty.status).toBe(400);
    expect(((await empty.json()) as ErrorResponse).error).toBeString();

    // All explicit zeros
    const zeros = await purchase(token, tenantId, {
      memoryMb: 0,
      diskMb: 0,
      cpuPercent: 0,
      serverSlots: 0,
    });
    expect(zeros.status).toBe(400);
    expect(((await zeros.json()) as ErrorResponse).error).toBeString();

    // Purely negative quantities are rejected (caught by the "nothing positive
    // was requested" check, so the message is 'No resources specified')
    const negOnly = await purchase(token, tenantId, { memoryMb: -512 });
    expect(negOnly.status).toBe(400);
    expect(((await negOnly.json()) as ErrorResponse).error).toBeString();

    // Mixed positive + negative is rejected as invalid quantities
    const mixed = await purchase(token, tenantId, { memoryMb: 100, diskMb: -50 });
    expect(mixed.status).toBe(400);
    expect(((await mixed.json()) as ErrorResponse).error).toBeString();

    // Fractions below 1 floor to zero
    const fractional = await purchase(token, tenantId, { memoryMb: 0.9 });
    expect(fractional.status).toBe(400);
    expect(((await fractional.json()) as ErrorResponse).error).toBeString();

    // Non-numeric quantity alone is treated as nothing requested
    const nonNumeric = await purchase(token, tenantId, { memoryMb: 'lots' });
    expect(nonNumeric.status).toBe(400);
    expect(((await nonNumeric.json()) as ErrorResponse).error).toBeString();

    // None of the rejected attempts may touch the wallet or extras
    expect(await getBalance(token, tenantId)).toBe(1_000);
    expect(await getExtras(token, tenantId)).toEqual({
      memoryMb: 0,
      diskMb: 0,
      cpuPercent: 0,
      serverSlots: 0,
    });
  });

  // A non-numeric quantity mixed with a valid one floors to NaN; it must be
  // rejected as 'Invalid quantities' rather than reaching the SQL UPDATE,
  // where NaN binds as NULL and crashes 500 on the NOT NULL constraint.
  test('non-numeric quantity mixed with a valid one returns 400, not a DB constraint crash', async () => {
    const { token, tenantId } = await newFundedTenant(1_000);

    const res = await purchase(token, tenantId, { memoryMb: 'abc', diskMb: 100 });
    expect(res.status).toBe(400);
    expect(((await res.json()) as ErrorResponse).error).toBeString();

    // Nothing was debited or granted
    expect(await getBalance(token, tenantId)).toBe(1_000);
    expect(await getExtras(token, tenantId)).toEqual({
      memoryMb: 0,
      diskMb: 0,
      cpuPercent: 0,
      serverSlots: 0,
    });
  });

  test('fractional units are rejected rather than silently rounded', async () => {
    const { token, tenantId } = await newFundedTenant(1_000);
    const res = await purchase(token, tenantId, { memoryMb: 10.9 });
    expect(res.status).toBe(400);
    expect(await getBalance(token, tenantId)).toBe(1_000);
    expect((await getExtras(token, tenantId)).memoryMb).toBe(0);
  });
});
