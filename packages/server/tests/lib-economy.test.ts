import { describe, test, expect } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { createHeliaDB, type HeliaDBClient } from '../db/index';
import { makeTestConfig } from './helpers';
import {
  runEconomyAbuseScan,
  MAX_REASONABLE_BALANCE_CENTS,
  MAX_EARNED_WINDOW_CENTS,
  EARNED_WINDOW_MINUTES,
  FUNNEL_DISTINCT_SENDERS,
} from '../lib/economy';

// Pure-DB unit tests for runEconomyAbuseScan: a real migrated sqlite :memory:
// HeliaDB per test (schema.yml resolves from cwd, i.e. packages/server). No
// app, no panel, no network — rows are seeded directly with explicit ISO
// createdAt timestamps so the 15-minute inflow window is deterministic.

let seq = 0;
function uniq(prefix: string): string {
  seq += 1;
  return `${prefix}_${process.pid}_${seq}_${Math.random().toString(36).slice(2, 8)}`;
}

function isoMinutesAgo(minutes: number): string {
  return new Date(Date.now() - minutes * 60_000).toISOString();
}

async function makeDB(): Promise<HeliaDBClient> {
  const cfg = await makeTestConfig(); // database.url => sqlite://:memory:
  const db = await createHeliaDB(cfg);
  await db.migrate();
  return db.client;
}

async function seedUser(client: HeliaDBClient): Promise<string> {
  const id = randomUUID();
  const now = new Date().toISOString();
  await client`INSERT INTO users ${client([
    {
      id,
      email: `${uniq('econ')}@test.com`,
      username: uniq('econ'),
      passwordHash: 'irrelevant',
      isAdmin: 0,
      economyLocked: 0,
      createdAt: now,
      updatedAt: now,
    },
  ])}`;
  return id;
}

async function seedTenant(
  client: HeliaDBClient,
  ownerUserId: string,
  creditsCents: number,
  paymentsEnabled = 1,
): Promise<string> {
  const id = randomUUID();
  const now = new Date().toISOString();
  await client`INSERT INTO tenants ${client([
    {
      id,
      name: uniq('tenant'),
      ownerUserId,
      packageId: 'default',
      creditsCents,
      paymentsEnabled,
      extraMemoryMb: 0,
      extraDiskMb: 0,
      extraCpuPercent: 0,
      extraServerSlots: 0,
      currentStreak: 0,
      createdAt: now,
      updatedAt: now,
    },
  ])}`;
  return id;
}

interface TxnSeed {
  tenantId: string;
  amountCents: number;
  type?: string;
  description?: string | null;
  minutesAgo: number;
  source?: string;
}

async function seedTxn(client: HeliaDBClient, txn: TxnSeed): Promise<void> {
  await client`INSERT INTO wallet_transactions ${client([
    {
      id: randomUUID(),
      tenantId: txn.tenantId,
      amountCents: txn.amountCents,
      type: txn.type ?? 'transfer',
      source: txn.source ?? 'unknown',
      counterpartyTenantId: null,
      counterpartyHandle: null,
      description: txn.description ?? null,
      createdAt: isoMinutesAgo(txn.minutesAgo),
    },
  ])}`;
}

interface TenantRow {
  creditsCents: number;
  paymentsEnabled: number;
}

async function getTenant(client: HeliaDBClient, id: string): Promise<TenantRow> {
  const rows = (await client`
    SELECT creditsCents, paymentsEnabled FROM tenants WHERE id = ${id} LIMIT 1
  `) as TenantRow[];
  expect(rows.length).toBe(1);
  return rows[0];
}

interface UserRow {
  economyLocked: number;
  economyLockReason: string | null;
  economyLockedAt: string | null;
}

async function getUser(client: HeliaDBClient, id: string): Promise<UserRow> {
  const rows = (await client`
    SELECT economyLocked, economyLockReason, economyLockedAt FROM users WHERE id = ${id} LIMIT 1
  `) as UserRow[];
  expect(rows.length).toBe(1);
  return rows[0];
}

interface AdjustmentRow {
  amountCents: number;
  description: string | null;
}

async function getAdjustments(client: HeliaDBClient, tenantId: string): Promise<AdjustmentRow[]> {
  return (await client`
    SELECT amountCents, description FROM wallet_transactions
    WHERE tenantId = ${tenantId} AND type = 'adjustment'
  `) as AdjustmentRow[];
}

describe('economy abuse review without confiscation', () => {
  test('large legitimate balances and staff compensation remain spendable', async () => {
    const client = await makeDB();
    const userId = await seedUser(client);
    const tenantId = await seedTenant(client, userId, MAX_REASONABLE_BALANCE_CENTS + 1);
    await seedTxn(client, {
      tenantId,
      amountCents: 907500,
      source: 'management',
      type: 'adjustment',
      description: 'Added by staff',
      minutesAgo: 2,
    });
    expect(await runEconomyAbuseScan(client)).toEqual({
      lockedUsers: 0,
      resetTenants: 0,
      bannedUsers: 0,
      reviewsCreated: 0,
    });
    expect(Number((await getTenant(client, tenantId)).creditsCents)).toBe(MAX_REASONABLE_BALANCE_CENTS + 1);
    expect(Number((await getUser(client, userId)).economyLocked)).toBe(0);
  });
  test('purchases are exempt regardless of their human-readable description', async () => {
    const client = await makeDB();
    const userId = await seedUser(client);
    const tenantId = await seedTenant(client, userId, 2_587_500);
    await seedTxn(client, {
      tenantId,
      amountCents: 2_587_500,
      source: 'purchase',
      type: 'adjustment',
      description: 'Card top-up',
      minutesAgo: 1,
    });
    expect((await runEconomyAbuseScan(client)).reviewsCreated).toBe(0);
    expect(Number((await getTenant(client, tenantId)).creditsCents)).toBe(2_587_500);
  });
  test('unusual rewards create one review without locking users or removing credits', async () => {
    const client = await makeDB();
    const userId = await seedUser(client);
    const tenantId = await seedTenant(client, userId, 600000);
    await seedTxn(client, {
      tenantId,
      amountCents: 600000,
      source: 'daily_reward',
      type: 'adjustment',
      description: 'purchase cannot disguise earned provenance',
      minutesAgo: 1,
    });
    expect((await runEconomyAbuseScan(client)).reviewsCreated).toBe(1);
    expect((await runEconomyAbuseScan(client)).reviewsCreated).toBe(0);
    expect(Number((await getTenant(client, tenantId)).creditsCents)).toBe(600000);
    expect(Number((await getUser(client, userId)).economyLocked)).toBe(0);
    expect(await getAdjustments(client, tenantId)).toHaveLength(1);
  });
  test('old inflows and an exact threshold do not create a review', async () => {
    const client = await makeDB();
    const userId = await seedUser(client);
    const tenantId = await seedTenant(client, userId, 600000);
    await seedTxn(client, {
      tenantId,
      amountCents: 600000,
      source: 'afk_reward',
      minutesAgo: EARNED_WINDOW_MINUTES + 1,
    });
    await seedTxn(client, { tenantId, amountCents: MAX_EARNED_WINDOW_CENTS, source: 'afk_reward', minutesAgo: 1 });
    expect((await runEconomyAbuseScan(client)).reviewsCreated).toBe(0);
  });
  test('multiple transfer sources create evidence rather than an automatic ban', async () => {
    const client = await makeDB();
    const userId = await seedUser(client);
    const tenantId = await seedTenant(client, userId, 10000);
    for (let i = 0; i < FUNNEL_DISTINCT_SENDERS; i++) {
      await client`INSERT INTO wallet_transactions ${client([{ id: randomUUID(), tenantId, amountCents: 1, type: 'transfer', counterpartyTenantId: await seedTenant(client, await seedUser(client), 0), createdAt: new Date().toISOString() }])}`;
    }
    expect((await runEconomyAbuseScan(client)).reviewsCreated).toBe(1);
    expect(Number((await client`SELECT banned FROM users WHERE id = ${userId}`)[0].banned)).toBe(0);
    expect(Number((await getTenant(client, tenantId)).creditsCents)).toBe(10000);
  });
});
