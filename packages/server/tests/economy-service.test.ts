import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { createHeliaDB, type HeliaDBClient } from '../db';
import type { ServerConfig } from '../../types';
import { changeWalletBalance, operationId, runEconomyOperation, transferWallet } from '../lib/wallet/service';
import { claimDailyReward, dailyStatus, rewardIdentity } from '../lib/rewards/daily';
import { accrueAfk, heartbeatAfk, startAfk } from '../lib/rewards/afk';
import { runControlAction } from '../lib/servers/actions';
import { applyCreditsToTenant } from '../lib/billing/transactions';
import type { Context } from 'hono';
import type { AppEnv } from '../lib/hono-env';
import { MAX_BALANCE_CENTS } from '@heliactyl/economy';
import type { WalletTransactionRow } from '../lib/tenants/types';

let client: HeliaDBClient;
beforeEach(async () => {
  const db = await createHeliaDB({ database: { url: 'sqlite://:memory:' } } as ServerConfig);
  await db.migrate();
  client = db.client;
});
afterEach(async () => {
  await client.close();
});

async function seed(initialBalance = 0) {
  const userId = crypto.randomUUID();
  const tenantId = crypto.randomUUID();
  await client`INSERT INTO users ${client([{ id: userId, username: userId, email: userId + '@test.com', isAdmin: false }])}`;
  await client`INSERT INTO tenants ${client([{ id: tenantId, name: 'Wallet', ownerUserId: userId, packageId: 'free', creditsCents: initialBalance, paymentsEnabled: true }])}`;
  await client`INSERT INTO tenant_members ${client([{ tenantId, userId, role: 'owner' }])}`;
  return { userId, tenantId };
}
async function balance(tenantId: string) {
  const [row] = await client`SELECT creditsCents FROM tenants WHERE id = ${tenantId}`;
  return Number(row.creditsCents);
}
async function ledger(tenantId: string) {
  return client<
    Array<WalletTransactionRow & { source: string; operationId: string }>
  >`SELECT * FROM wallet_transactions WHERE tenantId = ${tenantId}`;
}
function transfer(sender: string, recipient: string, cents: number, key = crypto.randomUUID()) {
  const id = operationId('test-transfer:' + sender, key);
  return runEconomyOperation(client, id, { recipient, cents }, (tx) =>
    transferWallet(tx, sender, recipient, cents, 'sender', 'recipient', id),
  );
}
async function refuseLedger() {
  await client.unsafe(
    "CREATE TRIGGER refuse_ledger BEFORE INSERT ON wallet_transactions BEGIN SELECT RAISE(ABORT, 'simulated ledger outage'); END",
  );
}
const now = new Date('2026-10-19T12:00:00Z');

describe('transactional wallet invariants', () => {
  test('racing debits cannot spend more than the funded balance', async () => {
    const sender = await seed(1000);
    const recipient = await seed();
    const results = await Promise.allSettled(
      Array.from({ length: 20 }, () => transfer(sender.tenantId, recipient.tenantId, 100)),
    );
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(10);
    expect(await balance(sender.tenantId)).toBe(0);
    expect(await balance(recipient.tenantId)).toBe(1000);
    expect(await ledger(sender.tenantId)).toHaveLength(10);
    expect(await ledger(recipient.tenantId)).toHaveLength(10);
  });
  test('a replay after a lost response returns one result and moves money only once', async () => {
    const sender = await seed(1000);
    const recipient = await seed();
    const key = crypto.randomUUID();
    const results = await Promise.all(
      Array.from({ length: 10 }, () => transfer(sender.tenantId, recipient.tenantId, 250, key)),
    );
    expect(results.every((result) => result.balanceCents === 750)).toBe(true);
    expect(results.every((result) => result.ok && result.recipientBalanceCents === 250)).toBe(true);
    expect(await balance(sender.tenantId)).toBe(750);
    expect(await balance(recipient.tenantId)).toBe(250);
    expect(await ledger(sender.tenantId)).toHaveLength(1);
    const [outgoing] = await ledger(sender.tenantId);
    expect(outgoing).toMatchObject({
      amountCents: -250,
      source: 'transfer',
      type: 'transfer',
      counterpartyTenantId: recipient.tenantId,
      counterpartyHandle: 'recipient',
      description: 'Transfer to @recipient',
      pocketId: null,
      operationId: operationId('test-transfer:' + sender.tenantId, key),
    });
    const [incoming] = await ledger(recipient.tenantId);
    expect(incoming).toMatchObject({
      amountCents: 250,
      source: 'transfer',
      type: 'transfer',
      counterpartyTenantId: sender.tenantId,
      counterpartyHandle: 'sender',
      description: 'Transfer from @sender',
    });
    await expect(transfer(sender.tenantId, recipient.tenantId, 251, key)).rejects.toThrow('different request');
  });
  test('failure to write history rolls back both wallets and permits the same intent to retry', async () => {
    const sender = await seed(1000);
    const recipient = await seed();
    const key = crypto.randomUUID();
    await refuseLedger();
    await expect(transfer(sender.tenantId, recipient.tenantId, 250, key)).rejects.toThrow();
    expect(await balance(sender.tenantId)).toBe(1000);
    expect(await balance(recipient.tenantId)).toBe(0);
    expect(await client`SELECT * FROM economy_operations`).toHaveLength(0);
    await client.unsafe('DROP TRIGGER refuse_ledger');
    await transfer(sender.tenantId, recipient.tenantId, 250, key);
    expect(await balance(sender.tenantId)).toBe(750);
  });
  test.each([0, -1, 0.5, NaN, Infinity, MAX_BALANCE_CENTS + 1])(
    'invalid amount %s cannot change balances',
    async (amount) => {
      const sender = await seed(1000);
      const recipient = await seed();
      await expect(transfer(sender.tenantId, recipient.tenantId, amount)).rejects.toThrow();
      expect(await balance(sender.tenantId)).toBe(1000);
      expect(await ledger(sender.tenantId)).toHaveLength(0);
    },
  );
  test('self transfers and credit overflow roll back their debit', async () => {
    const sender = await seed(1000);
    await expect(transfer(sender.tenantId, sender.tenantId, 1)).rejects.toThrow('yourself');
    const recipient = await seed(MAX_BALANCE_CENTS);
    await expect(transfer(sender.tenantId, recipient.tenantId, 1)).rejects.toThrow();
    expect(await balance(sender.tenantId)).toBe(1000);
    expect(await balance(recipient.tenantId)).toBe(MAX_BALANCE_CENTS);
  });
  test('missing recipients roll back the sender debit', async () => {
    const sender = await seed(1000);
    await expect(transfer(sender.tenantId, crypto.randomUUID(), 100)).rejects.toThrow();
    expect(await balance(sender.tenantId)).toBe(1000);
  });
  test('idempotency keys are bounded and scoped to the actor', () => {
    expect(operationId('one', 'same')).not.toBe(operationId('two', 'same'));
    expect(operationId('one', 'same')).toBe(operationId('one', 'same'));
    expect(operationId('one')).not.toBe(operationId('one'));
    expect(() => operationId('scope', '')).toThrow('Invalid Idempotency-Key');
    expect(() => operationId('scope', 'x'.repeat(129))).toThrow();
    expect(() => operationId('scope', 'unsafe key')).toThrow();
    expect(operationId('scope', 'x'.repeat(128))).toHaveLength(64);
  });
  test('direct wallet credits validate amounts and persist complete history', async () => {
    const user = await seed(1000);
    for (const amountCents of [0.5, Infinity, MAX_BALANCE_CENTS + 1]) {
      await expect(
        client.begin((handle) =>
          changeWalletBalance(handle as HeliaDBClient, {
            tenantId: user.tenantId,
            amountCents,
            source: 'management',
            description: 'Staff gift',
          }),
        ),
      ).rejects.toThrow();
    }
    const pocketId = crypto.randomUUID();
    await client`INSERT INTO wallet_pockets ${client([{ id: pocketId, tenantId: user.tenantId, name: 'Reserve' }])}`;
    await client.begin((handle) =>
      changeWalletBalance(handle as HeliaDBClient, {
        tenantId: user.tenantId,
        amountCents: 100,
        source: 'management',
        description: 'Staff gift',
        pocketId,
      }),
    );
    const [entry] = await ledger(user.tenantId);
    expect(entry).toMatchObject({
      amountCents: 100,
      source: 'management',
      type: 'adjustment',
      description: 'Staff gift',
      counterpartyTenantId: null,
      counterpartyHandle: null,
      pocketId,
      operationId: null,
    });
    await expect(transfer(user.tenantId, (await seed()).tenantId, 1101)).rejects.toThrow('Insufficient balance');
  });
  test('a lost commit acknowledgment is recovered from the durable replay record', async () => {
    const user = await seed();
    const uncertain = new Proxy(client, {
      get(target, property) {
        if (property === 'begin')
          return async (callback: (tx: HeliaDBClient) => Promise<unknown>) => {
            await target.begin((handle) => callback(handle as HeliaDBClient));
            throw new Error('Connection lost after COMMIT');
          };
        return Reflect.get(target, property);
      },
    });
    const id = operationId('lost-ack', 'key');
    const result = await runEconomyOperation(uncertain, id, {}, async (tx) => {
      await changeWalletBalance(tx, {
        tenantId: user.tenantId,
        amountCents: 100,
        source: 'management',
        description: 'Gift',
      });
      return { balance: 100 };
    });
    expect(result).toEqual({ balance: 100 });
    expect(await balance(user.tenantId)).toBe(100);
  });
  test('transfer lock order and tagged descriptions are stable for opposite-direction requests', async () => {
    const users = [await seed(1000), await seed(1000)].toSorted((a, b) => b.tenantId.localeCompare(a.tenantId));
    const [sender, recipient] = users;
    const locks: string[] = [];
    const result = await client.begin((handle) => {
      const tx = new Proxy(handle, {
        apply(target, receiver, args: unknown[]) {
          const parts = args[0] as TemplateStringsArray;
          if (Array.isArray(parts) && parts.join('').includes('updatedAt = updatedAt')) locks.push(String(args[1]));
          return Reflect.apply(target, receiver, args);
        },
      });
      return transferWallet(tx, sender.tenantId, recipient.tenantId, 100, 'Sender#1234', 'Recipient#4321', 'tagged');
    });
    expect(locks).toEqual([sender.tenantId, recipient.tenantId].toSorted());
    expect(result).toEqual({ ok: true, balanceCents: 900, recipientBalanceCents: 1100 });
    expect((await ledger(sender.tenantId))[0].description).toBe('Transfer to Recipient#4321');
    expect((await ledger(recipient.tenantId))[0].description).toBe('Transfer from Sender#1234');
  });
  test('root queries cannot observe or join another request transaction', async () => {
    const user = await seed(1000);
    let release!: () => void;
    let entered!: () => void;
    const inside = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const write = client
      .begin(async (tx) => {
        await tx`UPDATE tenants SET creditsCents = 0 WHERE id = ${user.tenantId}`;
        entered();
        await gate;
        throw new Error('rollback');
      })
      .catch(() => undefined);
    await inside;
    let observed = false;
    const read = balance(user.tenantId).then((value) => {
      observed = true;
      return value;
    });
    await Bun.sleep(1);
    expect(observed).toBe(false);
    release();
    await write;
    expect(await read).toBe(1000);
  });
});

describe('durable daily claims', () => {
  test('legacy claim timestamps prevent duplicate minting even with missing streak metadata', async () => {
    const user = await seed();
    await client`UPDATE tenants SET lastDailyRewardClaimISO = ${now.toISOString()} WHERE id = ${user.tenantId}`;
    expect((await dailyStatus(client, user.userId, now)).lastClaimISO).toBe(now.toISOString());
    await expect(claimDailyReward(client, user.userId, user.tenantId, now)).rejects.toThrow('Already claimed today');
    expect(await balance(user.tenantId)).toBe(0);
  });
  test('legacy streaks are retained and migrated into identity history', async () => {
    const user = await seed();
    await client`UPDATE tenants SET currentStreak = 4, lastStreakUpdateISO = '2026-10-18T00:00:00.000Z' WHERE id = ${user.tenantId}`;
    const result = await claimDailyReward(client, user.userId, user.tenantId, now);
    expect(result.streakBonusCents).toBe(2000);
    const status = await dailyStatus(client, user.userId, now);
    expect(status).toMatchObject({ currentStreak: 5, lastClaimISO: now.toISOString(), canClaim: false });
    expect(
      (await client`SELECT lastStreakUpdateISO FROM tenants WHERE id = ${user.tenantId}`)[0].lastStreakUpdateISO,
    ).toBe('2026-10-19T00:00:00.000Z');
    expect((await ledger(user.tenantId))[0].description).toBe('Daily reward');
    expect(await rewardIdentity(client, user.userId)).toBe('user:' + user.userId);
    await client`UPDATE users SET discordId = 'identity-42' WHERE id = ${user.userId}`;
    expect(await rewardIdentity(client, user.userId)).toBe('discord:identity-42');
  });
  test('consecutive UTC claims preserve streaks, amounts, and ledger provenance', async () => {
    const user = await seed();
    const first = await claimDailyReward(client, user.userId, user.tenantId, new Date('2026-10-18T23:59:59Z'));
    expect(first).toEqual({
      ok: true,
      balanceCents: 7500,
      baseRewardCents: 7500,
      streakBonusCents: 0,
      totalRewardCents: 7500,
      newStreak: 1,
    });
    const second = await claimDailyReward(client, user.userId, user.tenantId, now);
    expect(second).toEqual({
      ok: true,
      balanceCents: 15500,
      baseRewardCents: 7500,
      streakBonusCents: 500,
      totalRewardCents: 8000,
      newStreak: 2,
    });
    const rows = await ledger(user.tenantId);
    expect(rows.filter((row) => row.source === 'daily_reward')).toHaveLength(3);
    expect(rows.find((row) => row.amountCents === 500)?.description).toBe('Streak bonus (1 days)');
    const [claim] = await client`SELECT * FROM reward_claims WHERE period = '2026-10-19'`;
    expect(claim).toMatchObject({
      identityKey: 'user:' + user.userId,
      rewardType: 'daily',
      userId: user.userId,
      tenantId: user.tenantId,
      amountCents: 8000,
      streak: 2,
      period: '2026-10-19',
    });
  });
  test('a Discord identity keeps its claim after account recreation', async () => {
    const user = await seed();
    await client`UPDATE users SET discordId = 'durable-discord' WHERE id = ${user.userId}`;
    await claimDailyReward(client, user.userId, user.tenantId, now);
    await client`UPDATE users SET discordId = NULL WHERE id = ${user.userId}`;
    const recreated = await seed();
    await client`UPDATE users SET discordId = 'durable-discord' WHERE id = ${recreated.userId}`;
    await expect(claimDailyReward(client, recreated.userId, recreated.tenantId, now)).rejects.toThrow(
      'Already claimed',
    );
  });
  test('many teams cannot multiply one identity daily reward', async () => {
    const user = await seed();
    const secondId = crypto.randomUUID();
    await client`INSERT INTO tenants ${client([{ id: secondId, name: 'Disposable', ownerUserId: user.userId, packageId: 'free' }])}`;
    const results = await Promise.allSettled(
      Array.from({ length: 12 }, (_, index) =>
        claimDailyReward(client, user.userId, index % 2 ? user.tenantId : secondId, now),
      ),
    );
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect((await balance(user.tenantId)) + (await balance(secondId))).toBe(7500);
    expect(await client`SELECT * FROM reward_claims`).toHaveLength(1);
  });
  test('deleting the rewarded team does not reset eligibility', async () => {
    const user = await seed();
    await claimDailyReward(client, user.userId, user.tenantId, now);
    await client`DELETE FROM tenants WHERE id = ${user.tenantId}`;
    const newId = crypto.randomUUID();
    await client`INSERT INTO tenants ${client([{ id: newId, name: 'Again', ownerUserId: user.userId, packageId: 'free' }])}`;
    await expect(claimDailyReward(client, user.userId, newId, now)).rejects.toThrow('Already claimed');
    expect(await balance(newId)).toBe(0);
  });
  test('non-owners, missing users, locked and banned users cannot claim', async () => {
    const owner = await seed();
    const other = await seed();
    await expect(claimDailyReward(client, other.userId, owner.tenantId, now)).rejects.toThrow('owner');
    await client`UPDATE users SET economyLocked = TRUE WHERE id = ${owner.userId}`;
    await expect(claimDailyReward(client, owner.userId, owner.tenantId, now)).rejects.toThrow('eligible');
    await client`UPDATE users SET economyLocked = FALSE, banned = TRUE WHERE id = ${owner.userId}`;
    await expect(claimDailyReward(client, owner.userId, owner.tenantId, now)).rejects.toThrow('eligible');
  });
  test('ledger failure rolls back the claim so a genuine retry can earn it', async () => {
    const user = await seed();
    await refuseLedger();
    await expect(claimDailyReward(client, user.userId, user.tenantId, now)).rejects.toThrow();
    expect(await balance(user.tenantId)).toBe(0);
    expect(await client`SELECT * FROM reward_claims`).toHaveLength(0);
    await client.unsafe('DROP TRIGGER refuse_ledger');
    expect((await claimDailyReward(client, user.userId, user.tenantId, now)).balanceCents).toBe(7500);
  });
});

describe('AFK claim and worker invariants', () => {
  test.each(['ban', 'lock', 'remove', 'permissions'])(
    'rechecks %s changes made after the worker snapshot',
    async (kind) => {
      const user = await seed();
      await startAfk(client, user.userId, user.tenantId, 0);
      const concurrent = new Proxy(client, {
        get(target, property) {
          if (property === 'begin')
            return async (callback: (tx: HeliaDBClient) => Promise<unknown>) => {
              if (kind === 'ban') await client`UPDATE users SET banned = TRUE WHERE id = ${user.userId}`;
              if (kind === 'lock') await client`UPDATE users SET economyLocked = TRUE WHERE id = ${user.userId}`;
              if (kind === 'remove') await client`DELETE FROM tenant_members WHERE userId = ${user.userId}`;
              if (kind === 'permissions') {
                const id = crypto.randomUUID();
                await client`INSERT INTO tenant_roles ${client([{ id, tenantId: user.tenantId, name: 'Restricted', permissions: '[]' }])}`;
                await client`UPDATE tenant_members SET role = ${'role:' + id} WHERE userId = ${user.userId}`;
              }
              return target.begin((handle) => callback(handle as HeliaDBClient));
            };
          return Reflect.get(target, property);
        },
      });
      expect(await accrueAfk(concurrent, 60_000)).toBe(0);
      expect(await balance(user.tenantId)).toBe(0);
      expect(await ledger(user.tenantId)).toHaveLength(0);
    },
  );
  test('parallel workers award one eligible minute with one history row', async () => {
    const user = await seed();
    const time = now.getTime();
    await startAfk(client, user.userId, user.tenantId, time);
    expect(await accrueAfk(client, time + 59_999)).toBe(0);
    const awarded = await Promise.all([accrueAfk(client, time + 60_000), accrueAfk(client, time + 60_000)]);
    expect(awarded.reduce((a, b) => a + b, 0)).toBe(1);
    expect(await balance(user.tenantId)).toBe(35);
    expect(await ledger(user.tenantId)).toHaveLength(1);
    expect((await ledger(user.tenantId))[0]).toMatchObject({
      source: 'afk_reward',
      description: 'AFK reward',
      amountCents: 35,
    });
  });
  test('an expired session cannot heartbeat itself back or earn offline time', async () => {
    const user = await seed();
    await startAfk(client, user.userId, user.tenantId, 0);
    await expect(heartbeatAfk(client, user.userId, user.tenantId, 70_001)).rejects.toThrow('No active');
    expect(await accrueAfk(client, 70_001)).toBe(0);
    expect(await balance(user.tenantId)).toBe(0);
  });
  test('one user cannot farm through two simultaneous teams', async () => {
    const user = await seed();
    await startAfk(client, user.userId, user.tenantId, 0);
    await expect(startAfk(client, user.userId, crypto.randomUUID(), 1)).rejects.toThrow('already');
  });
  test('a valid heartbeat extends a session while an expired one can be replaced', async () => {
    const user = await seed();
    expect(await startAfk(client, user.userId, user.tenantId, 0)).toEqual({ ok: true });
    expect(await heartbeatAfk(client, user.userId, user.tenantId, 60_000)).toEqual({ ok: true });
    expect(Number((await client`SELECT expiresAt FROM afk_sessions`)[0].expiresAt)).toBe(130_000);
    expect(await accrueAfk(client, 120_000)).toBe(1);
    await startAfk(client, user.userId, user.tenantId, 130_001);
    expect(Number((await client`SELECT lastAwardAt FROM afk_sessions`)[0].lastAwardAt)).toBe(130_001);
  });
  test('Discord enforcement rejects unlinked users and permits linked users and administrators', async () => {
    for (const kind of ['unlinked', 'linked', 'admin']) {
      const user = await seed();
      if (kind === 'linked')
        await client`UPDATE users SET discordId = ${'discord-' + user.userId} WHERE id = ${user.userId}`;
      if (kind === 'admin') await client`UPDATE users SET isAdmin = TRUE WHERE id = ${user.userId}`;
      await startAfk(client, user.userId, user.tenantId, now.getTime());
      await accrueAfk(client, now.getTime() + 60_000, true);
      expect(await balance(user.tenantId)).toBe(kind === 'unlinked' ? 0 : 35);
      if (kind !== 'unlinked') {
        const [claim] = await client`SELECT * FROM reward_claims WHERE userId = ${user.userId}`;
        const identity = kind === 'linked' ? 'discord:discord-' + user.userId : 'user:' + user.userId;
        const period = String(Math.floor((now.getTime() + 60_000) / 60_000));
        expect(claim).toMatchObject({
          claimKey: `afk:${identity}:${period}`,
          identityKey: identity,
          rewardType: 'afk',
          period,
          userId: user.userId,
          tenantId: user.tenantId,
          amountCents: 35,
        });
      }
    }
  });
});

describe('external controls and payment recovery', () => {
  test('repeated payment confirmations return the committed balance and one correctly attributed credit', async () => {
    const user = await seed(1000);
    const purchaseId = crypto.randomUUID();
    await client`INSERT INTO billing_purchases ${client([{ id: purchaseId, tenantId: user.tenantId, amountUsdCents: 500, creditsCents: 7500, status: 'pending' }])}`;
    const ctx = { get: () => ({ client, adapter: 'sqlite' }) } as unknown as Context<AppEnv>;
    const values = await Promise.all(
      Array.from({ length: 10 }, () => applyCreditsToTenant(ctx, user.tenantId, purchaseId)),
    );
    expect(values).toEqual(Array(10).fill(9625));
    const rows = await ledger(user.tenantId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      amountCents: 8625,
      source: 'purchase',
      type: 'adjustment',
      description: 'Credits purchase',
      operationId: 'purchase:' + purchaseId,
    });
    await expect(applyCreditsToTenant(ctx, crypto.randomUUID(), crypto.randomUUID())).rejects.toThrow(
      'Purchase not found',
    );
  });
  test('an action key cannot send an external command twice or change its payload', async () => {
    let calls = 0;
    const execute = async () => {
      calls++;
    };
    await runControlAction(client, 'same', { command: 'tps' }, execute);
    await runControlAction(client, 'same', { command: 'tps' }, execute);
    expect(calls).toBe(1);
    await expect(runControlAction(client, 'same', { command: 'stop' }, execute)).rejects.toThrow('another action');
  });
  test('an uncertain control outcome is not automatically sent again', async () => {
    await expect(
      runControlAction(client, 'uncertain', {}, async () => {
        throw new Error('connection lost');
      }),
    ).rejects.toThrow();
    let calls = 0;
    await expect(
      runControlAction(client, 'uncertain', {}, async () => {
        calls++;
      }),
    ).rejects.toThrow('already');
    expect(calls).toBe(0);
  });
  test('payment status, balance, and history roll back together on ledger failure', async () => {
    const user = await seed();
    const purchaseId = crypto.randomUUID();
    await client`INSERT INTO billing_purchases ${client([{ id: purchaseId, tenantId: user.tenantId, amountUsdCents: 500, creditsCents: 7500, status: 'pending' }])}`;
    const ctx = { get: () => ({ client, adapter: 'sqlite' }) } as unknown as Context<AppEnv>;
    await refuseLedger();
    await expect(applyCreditsToTenant(ctx, user.tenantId, purchaseId)).rejects.toThrow();
    expect((await client`SELECT status FROM billing_purchases WHERE id = ${purchaseId}`)[0].status).toBe('pending');
    expect(await balance(user.tenantId)).toBe(0);
    await client.unsafe('DROP TRIGGER refuse_ledger');
    expect(await applyCreditsToTenant(ctx, user.tenantId, purchaseId)).toBe(8625);
    expect(await ledger(user.tenantId)).toHaveLength(1);
  });
});

describe('durable identity and purchase boundaries', () => {
  test('linking Discord after deleting the claiming team does not reset the daily claim', async () => {
    const user = await seed();
    await claimDailyReward(client, user.userId, user.tenantId, now);
    await client`DELETE FROM tenants WHERE id = ${user.tenantId}`;
    await client`UPDATE users SET discordId = 'newly-linked' WHERE id = ${user.userId}`;
    const tenantId = crypto.randomUUID();
    await client`INSERT INTO tenants ${client([{ id: tenantId, name: 'Replacement', ownerUserId: user.userId, packageId: 'free' }])}`;
    await expect(claimDailyReward(client, user.userId, tenantId, now)).rejects.toThrow('Already claimed');
    expect(await balance(tenantId)).toBe(0);
  });
  test('two different payments race for exactly one welcome bonus', async () => {
    const user = await seed();
    const ids = [crypto.randomUUID(), crypto.randomUUID()];
    for (const id of ids)
      await client`INSERT INTO billing_purchases ${client([{ id, tenantId: user.tenantId, amountUsdCents: 500, creditsCents: 10000, status: 'pending' }])}`;
    const ctx = { get: () => ({ client, adapter: 'sqlite' }) } as unknown as Context<AppEnv>;
    await Promise.all(ids.map((id) => applyCreditsToTenant(ctx, user.tenantId, id)));
    expect(await balance(user.tenantId)).toBe(21500);
    expect((await ledger(user.tenantId)).map((row) => row.amountCents).toSorted((a, b) => a - b)).toEqual([
      10000, 11500,
    ]);
    const paid = await client<
      Array<{ creditsCents: number; status: string }>
    >`SELECT creditsCents, status FROM billing_purchases ORDER BY creditsCents`;
    expect(paid.map((row) => [Number(row.creditsCents), row.status])).toEqual([
      [10000, 'paid'],
      [11500, 'paid'],
    ]);
    await applyCreditsToTenant(ctx, user.tenantId, ids[0]);
    expect(await balance(user.tenantId)).toBe(21500);
  });
});

describe('runtime validation and current AFK permissions', () => {
  test('invalid runtime keys and missing wallets cannot be silently accepted', async () => {
    expect(() => operationId('scope', 123 as unknown as string)).toThrow('Invalid Idempotency-Key');
    await expect(
      client.begin((handle) =>
        changeWalletBalance(handle as HeliaDBClient, {
          tenantId: 'missing',
          amountCents: 1,
          source: 'management',
          description: 'Gift',
        }),
      ),
    ).rejects.toThrow('Wallet not found');
  });
  test.each([0, -1, 0.5])(
    'invalid persisted purchase credit %s cannot debit a wallet or mark the payment complete',
    async (amount) => {
      const user = await seed(1000);
      const id = crypto.randomUUID();
      await client`INSERT INTO billing_purchases ${client([{ id, tenantId: user.tenantId, amountUsdCents: 500, creditsCents: amount, status: 'pending' }])}`;
      const ctx = { get: () => ({ client, adapter: 'sqlite' }) } as unknown as Context<AppEnv>;
      await expect(applyCreditsToTenant(ctx, user.tenantId, id)).rejects.toThrow();
      expect(await balance(user.tenantId)).toBe(1000);
      expect((await client`SELECT status FROM billing_purchases WHERE id = ${id}`)[0].status).toBe('pending');
      expect(await ledger(user.tenantId)).toHaveLength(0);
    },
  );
  test('an explicitly authorized non-owner can accrue AFK credits for the selected team', async () => {
    const owner = await seed();
    const user = await seed();
    const roleId = crypto.randomUUID();
    await client`INSERT INTO tenant_roles ${client([{ id: roleId, tenantId: owner.tenantId, name: 'Rewards', permissions: JSON.stringify(['rewards:view']) }])}`;
    await client`INSERT INTO tenant_members ${client([{ tenantId: owner.tenantId, userId: user.userId, role: 'role:' + roleId }])}`;
    await startAfk(client, user.userId, owner.tenantId, now.getTime());
    expect(await accrueAfk(client, now.getTime() + 60000)).toBe(1);
    expect(await balance(owner.tenantId)).toBe(35);
    expect(await balance(user.tenantId)).toBe(0);
  });
  test('unlinking Discord after the worker snapshot prevents the pending reward', async () => {
    const user = await seed();
    await client`UPDATE users SET discordId = 'linked' WHERE id = ${user.userId}`;
    await startAfk(client, user.userId, user.tenantId, now.getTime());
    let changed = false;
    const racing = new Proxy(client, {
      get(target, property) {
        if (property === 'begin')
          return async (callback: (tx: HeliaDBClient) => Promise<unknown>) => {
            if (!changed) {
              changed = true;
              await target`UPDATE users SET discordId = NULL WHERE id = ${user.userId}`;
            }
            return target.begin((tx) => callback(tx as HeliaDBClient));
          };
        return Reflect.get(target, property);
      },
    });
    expect(await accrueAfk(racing, now.getTime() + 60000, true)).toBe(0);
    expect(await balance(user.tenantId)).toBe(0);
  });
});

test('a legacy fractional balance cannot produce a new fractional balance or an unmatched ledger entry', async () => {
  const user = await seed(0.5);
  await expect(
    client.begin((handle) =>
      changeWalletBalance(handle as HeliaDBClient, {
        tenantId: user.tenantId,
        amountCents: 1,
        source: 'management',
        description: 'Gift',
      }),
    ),
  ).rejects.toThrow(/integer.*cents/);
  expect(await balance(user.tenantId)).toBe(0.5);
  expect(await ledger(user.tenantId)).toHaveLength(0);
});
