import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { createHeliaDB, type HeliaDBClient } from '../db';
import type { ServerConfig } from '../../types';
import type { PocketRow, WalletTransactionRow } from '../lib/tenants/types';
import { settlePocketInterest, transferPocket } from '../lib/wallet/pockets';
import { operationId, runEconomyOperation } from '../lib/wallet/service';
import { MAX_BALANCE_CENTS } from '@heliactyl/economy';

let client: HeliaDBClient;
let tenantId: string;
const now = new Date('2026-10-19T12:00:00Z');
const day = 86_400_000;
beforeEach(async () => {
  const db = await createHeliaDB({ database: { url: 'sqlite://:memory:' } } as ServerConfig);
  await db.migrate();
  client = db.client;
  const userId = crypto.randomUUID();
  tenantId = crypto.randomUUID();
  await client`INSERT INTO users ${client([{ id: userId }])}`;
  await client`INSERT INTO tenants ${client([{ id: tenantId, ownerUserId: userId, name: 'Pockets', packageId: 'free', creditsCents: 10000 }])}`;
});
afterEach(async () => {
  await client.close();
});
async function pocket(fields: Partial<PocketRow> = {}) {
  const id = crypto.randomUUID();
  await client`INSERT INTO wallet_pockets ${client([{ id, tenantId, name: 'Reserve', type: 'regular', balanceCents: 0, ...fields }])}`;
  return (await client<PocketRow[]>`SELECT * FROM wallet_pockets WHERE id = ${id}`)[0];
}
async function read(id: string) {
  return (await client<PocketRow[]>`SELECT * FROM wallet_pockets WHERE id = ${id}`)[0];
}
async function wallet() {
  return Number((await client`SELECT creditsCents FROM tenants WHERE id = ${tenantId}`)[0].creditsCents);
}
function move(
  id: string,
  amount: number,
  direction = 'to_pocket',
  dest: string | null = null,
  key: string = crypto.randomUUID(),
) {
  return runEconomyOperation(client, operationId('pocket:' + tenantId, key), { id, amount, direction, dest }, (tx) =>
    transferPocket(tx, tenantId, id, amount, direction, dest, now),
  );
}
function settle(value: PocketRow, at = now) {
  return client.begin((tx) => settlePocketInterest(tx as HeliaDBClient, value, at));
}
async function entries() {
  return client<Array<WalletTransactionRow & { source: string }>>`SELECT * FROM wallet_transactions ORDER BY rowid`;
}

describe('pocket conservation, ownership, and recovery', () => {
  test('a deposit and withdrawal preserve total money and record both legs', async () => {
    const p = await pocket();
    expect(await move(p.id, 1200)).toEqual({ ok: true, walletBalanceCents: 8800, pocketBalanceCents: 1200 });
    expect(await move(p.id, 200, 'from_pocket')).toEqual({
      ok: true,
      walletBalanceCents: 9000,
      pocketBalanceCents: 1000,
    });
    const rows = await entries();
    expect(rows.map((r) => [Number(r.amountCents), r.pocketId, r.description])).toEqual([
      [-1200, null, 'Transfer to pocket "Reserve"'],
      [1200, p.id, 'Transfer from main wallet'],
      [-200, p.id, 'Transfer to main wallet'],
      [200, null, 'Transfer from pocket "Reserve"'],
    ]);
    expect(rows.every((r) => r.type === 'pocket_transfer' && r.source === 'pocket_transfer')).toBe(true);
    expect((await read(p.id)).lastInterestAt).toBeNull();
  });
  test('pocket-to-pocket moves neither debit nor credit the main wallet', async () => {
    const a = await pocket({ balanceCents: 1000, name: 'One' });
    const b = await pocket({ name: 'Two' });
    expect(await move(a.id, 350, 'to_pocket_id', b.id)).toEqual({
      ok: true,
      fromPocketBalanceCents: 650,
      toPocketBalanceCents: 350,
    });
    expect(await wallet()).toBe(10000);
    expect((await entries()).map((r) => [r.pocketId, Number(r.amountCents), r.description])).toEqual([
      [a.id, -350, 'Transfer to pocket "Two"'],
      [b.id, 350, 'Transfer from pocket "One"'],
    ]);
  });
  test('concurrent overspending and repeated request keys cannot create credit', async () => {
    const p = await pocket();
    const attempts = await Promise.allSettled(Array.from({ length: 20 }, () => move(p.id, 1000)));
    expect(attempts.filter((r) => r.status === 'fulfilled')).toHaveLength(10);
    const results = await Promise.all(Array.from({ length: 5 }, () => move(p.id, 100, 'from_pocket', null, 'replay')));
    expect(results.every((r) => r.walletBalanceCents === 100)).toBe(true);
    expect(await wallet()).toBe(100);
    expect(Number((await read(p.id)).balanceCents)).toBe(9900);
    expect(await entries()).toHaveLength(22);
  });
  test('a failed second ledger entry rolls back balance, interest timestamp, and staking lock', async () => {
    const p = await pocket({ type: 'staking', stakingDurationDays: 7, interestRatePerDay: 0.01 });
    await client.unsafe(
      "CREATE TRIGGER refuse_pocket BEFORE INSERT ON wallet_transactions WHEN NEW.pocketId IS NOT NULL BEGIN SELECT RAISE(ABORT, 'ledger unavailable'); END",
    );
    await expect(move(p.id, 500)).rejects.toThrow('ledger unavailable');
    expect(await wallet()).toBe(10000);
    expect(await read(p.id)).toMatchObject({ balanceCents: 0, lockedUntil: null, lastInterestAt: null });
    expect(await entries()).toHaveLength(0);
    expect(await client`SELECT * FROM economy_operations`).toHaveLength(0);
  });
  test.each([0, -1, 0.5, NaN, Infinity, MAX_BALANCE_CENTS + 1])(
    'invalid amount %s leaves money unchanged',
    async (amount) => {
      const p = await pocket();
      await expect(move(p.id, amount)).rejects.toThrow();
      expect(await wallet()).toBe(10000);
      expect(Number((await read(p.id)).balanceCents)).toBe(0);
    },
  );
  test('self, absent, foreign, and invalid destinations cannot move credit', async () => {
    const p = await pocket({ balanceCents: 1000 });
    const foreign = await pocket();
    // Wrong tenant ownership is checked on both the source and destination.
    await expect(move(p.id, 1, 'other')).rejects.toThrow('Invalid direction');
    await expect(move(p.id, 1, 'to_pocket_id', p.id)).rejects.toThrow('same pocket');
    await expect(move(p.id, 1, 'to_pocket_id')).rejects.toThrow('Destination pocket not found');
    await expect(move(p.id, 1, 'to_pocket_id', 'missing')).rejects.toThrow('Destination pocket not found');
    await expect(move('missing', 1)).rejects.toThrow('Pocket not found');
    await expect(
      client.begin((tx) => transferPocket(tx as HeliaDBClient, 'foreign', foreign.id, 1, 'from_pocket', null, now)),
    ).rejects.toThrow('Pocket not found');
    expect(await wallet()).toBe(10000);
    expect(Number((await read(p.id)).balanceCents)).toBe(1000);
  });
  test('insufficient balances and either balance cap roll back all legs', async () => {
    const p = await pocket({ balanceCents: 10 });
    await expect(move(p.id, 11, 'from_pocket')).rejects.toThrow('Insufficient pocket balance');
    await expect(move(p.id, 10001)).rejects.toThrow('Insufficient balance');
    await client`UPDATE wallet_pockets SET balanceCents = ${MAX_BALANCE_CENTS} WHERE id = ${p.id}`;
    await expect(move(p.id, 1)).rejects.toThrow('Pocket limit');
    await client`UPDATE tenants SET creditsCents = ${MAX_BALANCE_CENTS} WHERE id = ${tenantId}`;
    await expect(move(p.id, 1, 'from_pocket')).rejects.toThrow('Wallet limit');
    expect(await wallet()).toBe(MAX_BALANCE_CENTS);
    expect(Number((await read(p.id)).balanceCents)).toBe(MAX_BALANCE_CENTS);
    expect(await entries()).toHaveLength(0);
  });
});

describe('interest and staking boundaries', () => {
  test('complete days pay simple interest once, retain the remaining hours, and record provenance', async () => {
    const stamp = new Date(now.getTime() - 2.5 * day).toISOString();
    const p = await pocket({ type: 'savings', balanceCents: 10000, interestRatePerDay: 0.001, lastInterestAt: stamp });
    expect(await settle(p)).toEqual({ interest: 20, fullDays: 2 });
    expect(await settle({ ...p, lastInterestAt: stamp })).toBeNull();
    const after = await read(p.id);
    expect(Number(after.balanceCents)).toBe(10020);
    expect(after.lastInterestAt).toBe(new Date(now.getTime() - 0.5 * day).toISOString());
    expect((await entries())[0]).toMatchObject({
      tenantId,
      pocketId: p.id,
      amountCents: 20,
      type: 'adjustment',
      source: 'pocket_interest',
      description: 'Interest earned: 2 day(s) at 0.1% per day',
    });
  });
  test.each([0, -1, 0.031, NaN, Infinity])('invalid rate %s fails without advancing interest', async (rate) => {
    const p = await pocket({
      type: 'savings',
      balanceCents: 10000,
      lastInterestAt: new Date(now.getTime() - day).toISOString(),
    });
    await expect(settle({ ...p, interestRatePerDay: rate })).rejects.toThrow('Invalid pocket interest configuration');
    expect(Number((await read(p.id)).balanceCents)).toBe(10000);
    expect((await read(p.id)).lastInterestAt).toBe(p.lastInterestAt);
  });
  test('unfunded, regular, unset, future, fractional-day, and invalid clocks cannot mint interest', async () => {
    const p = await pocket({
      type: 'savings',
      balanceCents: 1,
      interestRatePerDay: 0.001,
      lastInterestAt: new Date(now.getTime() - day).toISOString(),
    });
    expect(await settle(p)).toBeNull();
    for (const values of [
      { type: 'regular' as const },
      { lastInterestAt: null },
      { lastInterestAt: now.toISOString() },
      { lastInterestAt: new Date(now.getTime() + day).toISOString() },
      { lastInterestAt: 'invalid' },
    ]) {
      expect(await settle({ ...p, balanceCents: 10000, ...values })).toBeNull();
    }
    expect(await entries()).toHaveLength(0);
  });
  test('a new deposit only earns past interest on the old principal, and starts a fresh clock', async () => {
    const p = await pocket({
      type: 'savings',
      balanceCents: 10000,
      interestRatePerDay: 0.001,
      lastInterestAt: new Date(now.getTime() - 2 * day).toISOString(),
    });
    expect(await move(p.id, 1000)).toMatchObject({ walletBalanceCents: 9000, pocketBalanceCents: 11020 });
    expect((await read(p.id)).lastInterestAt).toBe(now.toISOString());
    expect(await settle(await read(p.id))).toBeNull();
  });
  test('interest over the pocket cap rolls back its timestamp and credit', async () => {
    const p = await pocket({
      type: 'savings',
      balanceCents: MAX_BALANCE_CENTS,
      interestRatePerDay: 0.03,
      lastInterestAt: new Date(now.getTime() - day).toISOString(),
    });
    await expect(settle(p)).rejects.toThrow('Pocket limit');
    expect((await read(p.id)).lastInterestAt).toBe(p.lastInterestAt);
    expect(await entries()).toHaveLength(0);
  });
  test('locked staking cannot withdraw or hop pockets, and can withdraw at the exact deadline', async () => {
    const p = await pocket({
      type: 'staking',
      balanceCents: 1000,
      lockedUntil: new Date(now.getTime() + 1).toISOString(),
    });
    const destination = await pocket();
    await expect(move(p.id, 1, 'from_pocket')).rejects.toThrow('Staking is locked until');
    await expect(move(p.id, 1, 'to_pocket_id', destination.id)).rejects.toThrow('Staking is locked until');
    await client`UPDATE wallet_pockets SET lockedUntil = ${now.toISOString()} WHERE id = ${p.id}`;
    expect(await move(p.id, 1000, 'from_pocket')).toMatchObject({ walletBalanceCents: 11000, pocketBalanceCents: 0 });
  });
  test('deposits start and extend staking locks without shortening a longer existing lock', async () => {
    for (const lockedUntil of [
      null,
      new Date(now.getTime() + day).toISOString(),
      new Date(now.getTime() + 8 * day).toISOString(),
    ]) {
      const p = await pocket({ type: 'staking', stakingDurationDays: 7, interestRatePerDay: 0.01, lockedUntil });
      await move(p.id, 100);
      expect((await read(p.id)).lockedUntil).toBe(
        lockedUntil && new Date(lockedUntil).getTime() > now.getTime() + 7 * day
          ? lockedUntil
          : new Date(now.getTime() + 7 * day).toISOString(),
      );
      expect((await read(p.id)).lastInterestAt).toBe(now.toISOString());
    }
  });
});

describe('legacy pocket data and deterministic locking', () => {
  test('non-staking pockets ignore legacy lock and duration fields; nullable staking durations stay unlocked', async () => {
    const future = new Date(now.getTime() + 30 * day).toISOString();
    const regular = await pocket({ balanceCents: 1000, lockedUntil: future, stakingDurationDays: 7 });
    await move(regular.id, 1, 'from_pocket');
    const savings = await pocket({ type: 'savings', balanceCents: 1000, stakingDurationDays: 7 });
    await move(savings.id, 1);
    expect((await read(savings.id)).lockedUntil).toBeNull();
    const legacy = await pocket({ type: 'staking', stakingDurationDays: null });
    await move(legacy.id, 1);
    expect((await read(legacy.id)).lockedUntil).toBeNull();
  });
  test('staking interest is payable for complete elapsed days and retains the rate and type in history', async () => {
    const p = await pocket({
      type: 'staking',
      balanceCents: 10000,
      interestRatePerDay: 0.03,
      lastInterestAt: new Date(now.getTime() - day).toISOString(),
    });
    expect(await settle(p)).toEqual({ fullDays: 1, interest: 300 });
    expect((await read(p.id)).balanceCents).toBe(10300);
    expect((await entries())[0].description).toBe('Interest earned: 1 day(s) at 3.0% per day');
  });
  test('an irrelevant destination cannot change a main-wallet movement', async () => {
    const p = await pocket();
    await move(p.id, 100, 'to_pocket', 'does-not-exist');
    await move(p.id, 100, 'to_pocket', p.id);
    expect(await move(p.id, 50, 'from_pocket', 'does-not-exist')).toMatchObject({
      walletBalanceCents: 9850,
      pocketBalanceCents: 150,
    });
  });
  test('two pocket locks are taken in sorted order, even when the source sorts last', async () => {
    const values = [await pocket({ balanceCents: 1000 }), await pocket({ balanceCents: 1000 })].toSorted((a, b) =>
      a.id.localeCompare(b.id),
    );
    const locks: string[] = [];
    await client.begin((handle) => {
      const tx = new Proxy(handle, {
        apply(target, receiver, args: unknown[]) {
          if (Array.isArray(args[0]) && args[0].join('').includes('updatedAt = updatedAt')) locks.push(String(args[1]));
          return Reflect.apply(target, receiver, args);
        },
      });
      return transferPocket(tx, tenantId, values[1].id, 100, 'to_pocket_id', values[0].id, now);
    });
    expect(locks).toEqual(values.map((p) => p.id));
  });
});

test('monthly interest uses exact cents rather than binary floating-point truncation', async () => {
  const p = await pocket({
    type: 'savings',
    balanceCents: 4100,
    interestRatePerDay: 0.001,
    lastInterestAt: new Date(now.getTime() - 30 * day).toISOString(),
  });
  expect(await settle(p)).toEqual({ interest: 123, fullDays: 30 });
  expect((await read(p.id)).balanceCents).toBe(4223);
});

test('a legacy fractional pocket cannot contaminate the main wallet or write partial history', async () => {
  const p = await pocket({ balanceCents: 1.5 });
  await expect(move(p.id, 1, 'from_pocket')).rejects.toThrow(/integer.*cents/);
  expect(await wallet()).toBe(10000);
  expect((await read(p.id)).balanceCents).toBe(1.5);
  expect(await entries()).toHaveLength(0);
});
