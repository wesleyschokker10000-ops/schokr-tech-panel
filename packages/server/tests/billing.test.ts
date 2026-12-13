/**
 * Billing module tests — hermetic, no Stripe network.
 *
 * - A fake Pterodactyl panel (Bun.serve on an ephemeral port) backs user
 *   registration, which creates a tenant panel user.
 * - Stripe is never reached: the "configured" app uses a dummy secret key and
 *   only exercises paths that skip Stripe calls (purchases inserted directly
 *   into the app DB carry no stripeSessionId/stripePaymentIntentId, and the
 *   cancel route only talks to Stripe when those identifiers exist).
 * - The double-credit guard is tested against applyCreditsToTenant directly,
 *   with a real migrated :memory: HeliaDB behind a minimal fake Hono context.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import type { Context } from 'hono';
import { createApp } from '../index';
import { createHeliaDB, type HeliaDBClient } from '../db';
import type { AppEnv } from '../lib/hono-env';
import { applyCreditsToTenant } from '../lib/billing/transactions';
import { makeTestApp, makeTestConfig } from './helpers';

type Fetcher = (request: Request) => Promise<Response>;

interface PurchaseItem {
  id: string;
  stripeSessionId: string | null;
  amountUsdCents: number;
  creditsCents: number;
  status: string;
  createdAt: string;
  completedAt: string | null;
}

// ---------------------------------------------------------------------------
// Fake Pterodactyl panel + two app instances (billing configured / absent)
// ---------------------------------------------------------------------------

let panel: ReturnType<typeof Bun.serve>;
let nextPanelUserId = 1;

let unconfiguredFetch: Fetcher;
let configuredFetch: Fetcher;
let configuredDb: HeliaDBClient;

beforeAll(async () => {
  panel = Bun.serve({
    port: 0,
    fetch(req) {
      const url = new URL(req.url);
      if (req.method === 'POST' && url.pathname === '/api/application/users') {
        return Response.json({ object: 'user', attributes: { id: nextPanelUserId++ } }, { status: 201 });
      }
      if (req.method === 'GET' && url.pathname === '/api/application/nests') {
        return Response.json({ data: [] });
      }
      return Response.json({ error: 'Unhandled fake panel path', path: url.pathname }, { status: 501 });
    },
  });
  const panelUrl = `http://127.0.0.1:${panel.port}`;
  const pterodactyl = { url: panelUrl, apiKey: 'test-app-key', clientKey: 'test-client-key' };

  // App with billing absent from config entirely.
  const { app: appWithoutBilling } = await makeTestApp({ pterodactyl, billing: undefined });
  unconfiguredFetch = (request) => Promise.resolve(appWithoutBilling.fetch(request));

  // App with billing configured (dummy keys; Stripe is never called). Built
  // via createApp directly so the test can reach the app's own DB client to
  // seed billing_purchases rows — there is no public insert route sans Stripe.
  const cfg = await makeTestConfig({
    pterodactyl,
    billing: {
      creditsPerUsd: 750,
      currency: 'usd',
      stripe: { secretKey: 'sk_test_dummy', publishableKey: 'pk_test_dummy' },
    },
  });
  const { app: appWithBilling, db, jobs } = await createApp({ config: cfg, serve: false });
  jobs.stop();
  configuredFetch = (request) => Promise.resolve(appWithBilling.fetch(request));
  configuredDb = db.client;
});

afterAll(() => {
  panel.stop(true);
});

// ---------------------------------------------------------------------------
// HTTP helpers
// ---------------------------------------------------------------------------

async function registerUser(fetcher: Fetcher): Promise<{ token: string }> {
  const email = `billing_${Math.random().toString(36).slice(2)}@test.com`;
  const username = `bill_${Math.random().toString(36).slice(2, 10)}`;
  const res = await fetcher(
    new Request('http://test/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, username, password: 'P@ssw0rd123' }),
    }),
  );
  expect(res.status).toBe(201);
  const json = (await res.json()) as { token?: string };
  expect(json.token).toBeTruthy();
  return { token: json.token as string };
}

async function defaultTenantId(fetcher: Fetcher, token: string): Promise<string> {
  const res = await fetcher(new Request('http://test/tenants', { headers: { Authorization: `Bearer ${token}` } }));
  expect(res.status).toBe(200);
  const json = (await res.json()) as { items?: Array<{ id?: string }> };
  const id = json.items?.[0]?.id;
  expect(id).toBeTruthy();
  return id as string;
}

async function memberOnTenant(fetcher: Fetcher): Promise<{ token: string; tenantId: string }> {
  const { token } = await registerUser(fetcher);
  const tenantId = await defaultTenantId(fetcher, token);
  return { token, tenantId };
}

/** Seed a billing_purchases row directly (no Stripe identifiers → the cancel
 *  route never calls out to Stripe for these rows). */
async function insertPurchase(
  client: HeliaDBClient,
  row: { tenantId: string; status: 'pending' | 'paid' | 'failed'; createdAt?: string },
): Promise<string> {
  const id = randomUUID();
  await client`INSERT INTO billing_purchases ${client([
    {
      id,
      tenantId: row.tenantId,
      amountUsdCents: 1000,
      creditsCents: 7500,
      status: row.status,
      createdAt: row.createdAt ?? new Date().toISOString(),
    },
  ])}`;
  return id;
}

async function listPurchases(fetcher: Fetcher, token: string, tenantId: string): Promise<PurchaseItem[]> {
  const res = await fetcher(
    new Request(`http://test/tenants/${tenantId}/billing/purchases`, {
      headers: { Authorization: `Bearer ${token}` },
    }),
  );
  expect(res.status).toBe(200);
  const json = (await res.json()) as { items: PurchaseItem[] };
  expect(Array.isArray(json.items)).toBe(true);
  return json.items;
}

// ---------------------------------------------------------------------------
// Billing not configured
// ---------------------------------------------------------------------------

describe('billing when not configured', () => {
  test('checkout returns 400 Billing not configured', async () => {
    const { token, tenantId } = await memberOnTenant(unconfiguredFetch);
    const res = await unconfiguredFetch(
      new Request(`http://test/tenants/${tenantId}/billing/checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ amountUsdCents: 1000 }),
      }),
    );
    expect(res.status).toBe(400);
    const json = (await res.json()) as { error?: string };
    expect(json.error).toBe('Billing not configured');
  });

  test('stripe public-key returns 400 Billing not configured', async () => {
    const { token, tenantId } = await memberOnTenant(unconfiguredFetch);
    const res = await unconfiguredFetch(
      new Request(`http://test/tenants/${tenantId}/billing/stripe/public-key`, {
        headers: { Authorization: `Bearer ${token}` },
      }),
    );
    expect(res.status).toBe(400);
    const json = (await res.json()) as { error?: string };
    expect(json.error).toBe('Billing not configured');
  });
});

// ---------------------------------------------------------------------------
// Stripe config endpoint
// ---------------------------------------------------------------------------

describe('stripe config endpoint', () => {
  test('returns the configured publishable key to members', async () => {
    const { token, tenantId } = await memberOnTenant(configuredFetch);
    const res = await configuredFetch(
      new Request(`http://test/tenants/${tenantId}/billing/stripe/public-key`, {
        headers: { Authorization: `Bearer ${token}` },
      }),
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as Record<string, unknown>;
    expect(json).toEqual({ publishableKey: 'pk_test_dummy' });
  });

  test('rejects unauthenticated and non-member requests with 403', async () => {
    const { tenantId } = await memberOnTenant(configuredFetch);

    const anonRes = await configuredFetch(new Request(`http://test/tenants/${tenantId}/billing/stripe/public-key`));
    expect(anonRes.status).toBe(403);

    const { token: strangerToken } = await registerUser(configuredFetch);
    const strangerRes = await configuredFetch(
      new Request(`http://test/tenants/${tenantId}/billing/stripe/public-key`, {
        headers: { Authorization: `Bearer ${strangerToken}` },
      }),
    );
    expect(strangerRes.status).toBe(403);
  });
});

// ---------------------------------------------------------------------------
// Purchases list
// ---------------------------------------------------------------------------

describe('purchases list', () => {
  test('starts empty for a fresh tenant', async () => {
    const { token, tenantId } = await memberOnTenant(configuredFetch);
    const items = await listPurchases(configuredFetch, token, tenantId);
    expect(items).toEqual([]);
  });

  test('returns row shape, newest first, scoped to the tenant', async () => {
    const { token, tenantId } = await memberOnTenant(configuredFetch);
    const other = await memberOnTenant(configuredFetch);

    const olderAt = new Date(Date.now() - 60_000).toISOString();
    const newerAt = new Date().toISOString();
    const olderId = await insertPurchase(configuredDb, { tenantId, status: 'pending', createdAt: olderAt });
    const newerId = await insertPurchase(configuredDb, { tenantId, status: 'pending', createdAt: newerAt });
    await insertPurchase(configuredDb, { tenantId: other.tenantId, status: 'pending' });

    const items = await listPurchases(configuredFetch, token, tenantId);
    expect(items.length).toBe(2);
    expect(items.map((i) => i.id)).toEqual([newerId, olderId]);

    const item = items[0];
    expect(item.amountUsdCents).toBe(1000);
    expect(item.creditsCents).toBe(7500);
    expect(item.status).toBe('pending');
    expect(item.stripeSessionId).toBeNull();
    expect(item.completedAt).toBeNull();
    expect(item.createdAt).toBe(newerAt);
    // Only the selected columns are exposed — tenantId stays internal.
    expect('tenantId' in (item as unknown as Record<string, unknown>)).toBe(false);
  });

  test('requires membership (403 for outsiders)', async () => {
    const { tenantId } = await memberOnTenant(configuredFetch);
    const { token: strangerToken } = await registerUser(configuredFetch);
    const res = await configuredFetch(
      new Request(`http://test/tenants/${tenantId}/billing/purchases`, {
        headers: { Authorization: `Bearer ${strangerToken}` },
      }),
    );
    expect(res.status).toBe(403);
    const json = (await res.json()) as { error?: string };
    expect(json.error).toBe('Forbidden');
  });
});

// ---------------------------------------------------------------------------
// Cancel purchase
// ---------------------------------------------------------------------------

describe('cancel purchase', () => {
  function cancelRequest(tenantId: string, purchaseId: string, token?: string): Request {
    return new Request(`http://test/tenants/${tenantId}/billing/purchases/${purchaseId}/cancel`, {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
  }

  test('marks a pending purchase failed', async () => {
    const { token, tenantId } = await memberOnTenant(configuredFetch);
    const purchaseId = await insertPurchase(configuredDb, { tenantId, status: 'pending' });

    const res = await configuredFetch(cancelRequest(tenantId, purchaseId, token));
    expect(res.status).toBe(200);
    const json = (await res.json()) as { ok?: boolean };
    expect(json.ok).toBe(true);

    const items = await listPurchases(configuredFetch, token, tenantId);
    const cancelled = items.find((i) => i.id === purchaseId);
    expect(cancelled?.status).toBe('failed');
    expect(cancelled?.completedAt).toBeNull();
  });

  test('refuses to cancel non-pending purchases with 400', async () => {
    const { token, tenantId } = await memberOnTenant(configuredFetch);
    const paidId = await insertPurchase(configuredDb, { tenantId, status: 'paid' });
    const failedId = await insertPurchase(configuredDb, { tenantId, status: 'failed' });

    for (const id of [paidId, failedId]) {
      const res = await configuredFetch(cancelRequest(tenantId, id, token));
      expect(res.status).toBe(400);
      const json = (await res.json()) as { error?: string };
      expect(json.error).toBe('Cannot cancel');
    }

    // Statuses unchanged
    const items = await listPurchases(configuredFetch, token, tenantId);
    expect(items.find((i) => i.id === paidId)?.status).toBe('paid');
    expect(items.find((i) => i.id === failedId)?.status).toBe('failed');
  });

  test('foreign member gets 403 on another tenant path and 404 via their own tenant', async () => {
    const owner = await memberOnTenant(configuredFetch);
    const stranger = await memberOnTenant(configuredFetch);
    const purchaseId = await insertPurchase(configuredDb, { tenantId: owner.tenantId, status: 'pending' });

    // Stranger is not a member of the owner's tenant → 403
    const forbidden = await configuredFetch(cancelRequest(owner.tenantId, purchaseId, stranger.token));
    expect(forbidden.status).toBe(403);

    // Stranger targeting the foreign purchase via their own tenant → 404
    const notFound = await configuredFetch(cancelRequest(stranger.tenantId, purchaseId, stranger.token));
    expect(notFound.status).toBe(404);

    // The owner's purchase is untouched
    const items = await listPurchases(configuredFetch, owner.token, owner.tenantId);
    expect(items.find((i) => i.id === purchaseId)?.status).toBe('pending');
  });

  test('unauthenticated cancel is rejected with 403', async () => {
    const { tenantId } = await memberOnTenant(configuredFetch);
    const purchaseId = await insertPurchase(configuredDb, { tenantId, status: 'pending' });
    const res = await configuredFetch(cancelRequest(tenantId, purchaseId));
    expect(res.status).toBe(403);
  });
});

// ---------------------------------------------------------------------------
// applyCreditsToTenant — double-credit guard (claim idempotency)
// ---------------------------------------------------------------------------

describe('applyCreditsToTenant claim idempotency', () => {
  test('concurrent/repeated confirms credit a purchase exactly once', async () => {
    // Real migrated :memory: HeliaDB, no app — applyCreditsToTenant only ever
    // reads `db` off the context.
    const cfg = await makeTestConfig();
    const db = await createHeliaDB(cfg);
    await db.migrate();
    const { client } = db;

    const dbVar: AppEnv['Variables']['db'] = { client, adapter: db.adapter };
    const fakeContext = {
      get: (key: 'db'): AppEnv['Variables']['db'] => {
        if (key !== 'db') throw new Error(`fake context only provides 'db', got '${key}'`);
        return dbVar;
      },
    } as unknown as Context<AppEnv>;

    const userId = randomUUID();
    const tenantId = randomUUID();
    await client`INSERT INTO users ${client([
      { id: userId, email: `idem_${userId}@test.com`, username: `idem_${userId.slice(0, 8)}`, passwordHash: 'x' },
    ])}`;
    await client`INSERT INTO tenants ${client([
      { id: tenantId, name: 'Idempotency', ownerUserId: userId, packageId: 'default', creditsCents: 250 },
    ])}`;
    const purchaseId = randomUUID();
    await client`INSERT INTO billing_purchases ${client([
      {
        id: purchaseId,
        tenantId,
        amountUsdCents: 1000,
        creditsCents: 7500,
        status: 'pending',
        createdAt: new Date().toISOString(),
      },
    ])}`;

    // Race two confirms of the same purchase: the atomic claim UPDATE lets
    // exactly one credit. The winner always reads the credited balance; the
    // loser may read before or after the winner's credit lands.
    const balances = await Promise.all([
      applyCreditsToTenant(fakeContext, tenantId, purchaseId),
      applyCreditsToTenant(fakeContext, tenantId, purchaseId),
    ]);
    expect(balances).toContain(250 + 8625);
    for (const balance of balances) expect(balance).toBe(250 + 8625);

    // A later repeat confirm is a no-op: the claim UPDATE matches zero rows
    // because status is already 'paid'.
    const repeatBalance = await applyCreditsToTenant(fakeContext, tenantId, purchaseId);
    expect(repeatBalance).toBe(250 + 8625);

    const [tenant] = (await client`SELECT creditsCents FROM tenants WHERE id = ${tenantId} LIMIT 1`) as [
      { creditsCents: number }?,
    ];
    expect(Number(tenant?.creditsCents)).toBe(250 + 8625);

    const [purchase] = (await client`
      SELECT status, creditsCents, completedAt FROM billing_purchases WHERE id = ${purchaseId} LIMIT 1
    `) as [{ status: string; creditsCents: number; completedAt: string | null }?];
    expect(purchase?.status).toBe('paid');
    expect(Number(purchase?.creditsCents)).toBe(8625);
    expect(purchase?.completedAt).toBeTruthy();

    // Exactly one wallet transaction was recorded for the purchase.
    const txRows = (await client`
      SELECT amountCents, type, description FROM wallet_transactions WHERE tenantId = ${tenantId}
    `) as Array<{ amountCents: number; type: string; description: string }>;
    expect(txRows.length).toBe(1);
    expect(Number(txRows[0].amountCents)).toBe(8625);
    expect(txRows[0].type).toBe('adjustment');
    expect(txRows[0].description).toBe('Credits purchase');
  });
});
