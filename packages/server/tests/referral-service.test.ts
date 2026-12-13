import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { createHeliaDB, type HeliaDBClient } from '../db';
import type { ServerConfig } from '../../types';
import { awardReferral } from '../lib/rewards/referrals';

let client: HeliaDBClient;
const now = new Date('2026-10-20T12:00:00Z');
beforeEach(async () => {
  const db = await createHeliaDB({ database: { url: 'sqlite://:memory:' } } as ServerConfig);
  await db.migrate();
  client = db.client;
});
afterEach(async () => {
  await client.close();
});
async function account(referrerId: string | null = null, discordId = crypto.randomUUID()) {
  const id = crypto.randomUUID();
  const tenantId = crypto.randomUUID();
  await client`INSERT INTO users ${client([{ id, discordId, referredByUserId: referrerId, createdAt: now.toISOString() }])}`;
  await client`INSERT INTO tenants ${client([{ id: tenantId, name: 'Rewards', ownerUserId: id, packageId: 'free' }])}`;
  return { id, tenantId, discordId };
}
async function balance(tenantId: string) {
  return Number((await client`SELECT creditsCents FROM tenants WHERE id = ${tenantId}`)[0].creditsCents);
}
function claim(user: Awaited<ReturnType<typeof account>>, referrer: Awaited<ReturnType<typeof account>>, at = now) {
  return awardReferral(client, user.id, referrer.id, user.discordId, at);
}

describe('referral payouts under real database transactions', () => {
  test('simultaneous claims pay both sides once and record identity, amount, and provenance', async () => {
    const referrer = await account();
    const user = await account(referrer.id);
    const results = await Promise.all(Array.from({ length: 12 }, () => claim(user, referrer)));
    expect(results.filter(Boolean)).toEqual([{ userTenantId: user.tenantId, referrerTenantId: referrer.tenantId }]);
    expect(await balance(user.tenantId)).toBe(10000);
    expect(await balance(referrer.tenantId)).toBe(5000);
    const rows = await client`SELECT * FROM wallet_transactions ORDER BY amountCents`;
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      tenantId: referrer.tenantId,
      amountCents: 5000,
      source: 'referral_reward',
      description: 'Referral bonus',
      operationId: `referral:referrer:${user.discordId}`,
    });
    expect(rows[1]).toMatchObject({
      tenantId: user.tenantId,
      amountCents: 10000,
      source: 'referral_reward',
      description: 'Referral signup bonus',
      operationId: `referral:new:${user.discordId}`,
    });
    expect((await client`SELECT * FROM referrals`)[0]).toMatchObject({
      referrerUserId: referrer.id,
      referredUserId: user.id,
      referrerTenantId: referrer.tenantId,
      referredTenantId: user.tenantId,
      referrerCreditsCents: 5000,
      referredCreditsCents: 10000,
      createdAt: now.toISOString(),
    });
    expect((await client`SELECT * FROM reward_claims`)[0]).toMatchObject({
      claimKey: `referral:${user.discordId}`,
      identityKey: `discord:${referrer.discordId}`,
      rewardType: 'referral_referrer',
      period: user.discordId,
      userId: referrer.id,
      tenantId: referrer.tenantId,
      amountCents: 5000,
      streak: 0,
      createdAt: now.toISOString(),
    });
    expect((await client`SELECT * FROM referral_discord_claims`)[0]).toEqual({
      discordId: user.discordId,
      createdAt: now.toISOString(),
    });
  });
  test('a failure on the referrer ledger rolls back both credits and all durable claims, and permits a retry', async () => {
    const referrer = await account();
    const user = await account(referrer.id);
    await client.unsafe(
      "CREATE TRIGGER refuse_referrer BEFORE INSERT ON wallet_transactions WHEN NEW.amountCents = 5000 BEGIN SELECT RAISE(ABORT, 'referrer ledger unavailable'); END",
    );
    await expect(claim(user, referrer)).rejects.toThrow('referrer ledger unavailable');
    expect(await balance(user.tenantId)).toBe(0);
    expect(await balance(referrer.tenantId)).toBe(0);
    for (const table of ['referrals', 'referral_discord_claims', 'reward_claims', 'wallet_transactions']) {
      expect(await client.unsafe(`SELECT * FROM ${table}`)).toHaveLength(0);
    }
    await client.unsafe('DROP TRIGGER refuse_referrer');
    expect(await claim(user, referrer)).not.toBeNull();
  });
  test('deleting a rewarded account cannot reuse its Discord identity', async () => {
    const referrer = await account();
    const user = await account(referrer.id);
    await claim(user, referrer);
    await client`DELETE FROM users WHERE id = ${user.id}`;
    const replacement = await account(referrer.id, user.discordId);
    expect(await claim(replacement, referrer)).toBeNull();
    expect(await balance(referrer.tenantId)).toBe(5000);
    expect(await balance(replacement.tenantId)).toBe(0);
  });
  test('racing new invitees cannot exceed the inviter daily limit, including after inviter account recreation', async () => {
    const referrer = await account();
    const users = [];
    for (let i = 0; i < 20; i++) users.push(await account(referrer.id));
    const results = await Promise.all(users.map((user) => claim(user, referrer)));
    expect(results.filter(Boolean)).toHaveLength(10);
    expect(await balance(referrer.tenantId)).toBe(50000);
    expect(await client`SELECT * FROM referrals`).toHaveLength(10);
    await client`DELETE FROM users WHERE id = ${referrer.id}`;
    const replacement = await account(null, referrer.discordId);
    const invitee = await account(replacement.id);
    expect(await claim(invitee, replacement)).toBeNull();
    expect(await balance(replacement.tenantId)).toBe(0);
  });
  test('old durable claims expire from the sliding limit while current legacy awards still count', async () => {
    const referrer = await account();
    const user = await account(referrer.id);
    for (let i = 0; i < 10; i++)
      await client`INSERT INTO reward_claims ${client([
        {
          claimKey: `old-${i}`,
          identityKey: `discord:${referrer.discordId}`,
          rewardType: 'referral_referrer',
          period: `old-${i}`,
          userId: referrer.id,
          tenantId: referrer.tenantId,
          amountCents: 5000,
          createdAt: new Date(now.getTime() - 86_400_001).toISOString(),
        },
      ])}`;
    expect(await claim(user, referrer)).not.toBeNull();
    for (let i = 0; i < 9; i++) {
      const legacy = await account(referrer.id);
      await client`INSERT INTO referrals ${client([{ id: crypto.randomUUID(), referrerUserId: referrer.id, referredUserId: legacy.id, createdAt: now.toISOString() }])}`;
    }
    expect(await claim(await account(referrer.id), referrer)).toBeNull();
  });
  test.each([
    'referrer-ban',
    'referrer-lock',
    'claimant-ban',
    'claimant-lock',
    'referrer-missing',
    'claimant-missing',
    'referrer-unlinked',
    'claimant-unlinked',
    'wrong-attribution',
    'future',
    'expired',
  ])('%s prevents all payouts', async (condition) => {
    const referrer = await account();
    const user = await account(referrer.id);
    if (condition === 'referrer-ban') await client`UPDATE users SET banned = TRUE WHERE id = ${referrer.id}`;
    if (condition === 'referrer-lock') await client`UPDATE users SET economyLocked = TRUE WHERE id = ${referrer.id}`;
    if (condition === 'claimant-ban') await client`UPDATE users SET banned = TRUE WHERE id = ${user.id}`;
    if (condition === 'claimant-lock') await client`UPDATE users SET economyLocked = TRUE WHERE id = ${user.id}`;
    if (condition === 'referrer-missing') await client`DELETE FROM users WHERE id = ${referrer.id}`;
    if (condition === 'claimant-missing') await client`DELETE FROM users WHERE id = ${user.id}`;
    if (condition === 'referrer-unlinked') await client`UPDATE users SET discordId = NULL WHERE id = ${referrer.id}`;
    if (condition === 'claimant-unlinked') await client`UPDATE users SET discordId = NULL WHERE id = ${user.id}`;
    if (condition === 'wrong-attribution') await client`UPDATE users SET referredByUserId = NULL WHERE id = ${user.id}`;
    if (condition === 'future')
      await client`UPDATE users SET createdAt = ${new Date(now.getTime() + 1).toISOString()} WHERE id = ${user.id}`;
    if (condition === 'expired')
      await client`UPDATE users SET createdAt = ${new Date(now.getTime() - 48 * 3600000 - 1).toISOString()} WHERE id = ${user.id}`;
    expect(await claim(user, referrer)).toBeNull();
    expect(await client`SELECT * FROM wallet_transactions`).toHaveLength(0);
    expect(await client`SELECT * FROM referral_discord_claims`).toHaveLength(0);
  });
  test('self attribution and a missing destination wallet cannot create orphaned awards', async () => {
    const referrer = await account();
    const user = await account(referrer.id);
    expect(await awardReferral(client, referrer.id, referrer.id, referrer.discordId, now)).toBeNull();
    await client`DELETE FROM tenants WHERE id = ${user.tenantId}`;
    expect(await claim(user, referrer)).toBeNull();
    expect(await client`SELECT * FROM referrals`).toHaveLength(0);
    const other = await account(referrer.id);
    await client`DELETE FROM tenants WHERE id = ${referrer.tenantId}`;
    expect(await claim(other, referrer)).toBeNull();
  });
  test('the full 48-hour claim window is inclusive', async () => {
    const referrer = await account();
    const user = await account(referrer.id);
    await client`UPDATE users SET createdAt = ${new Date(now.getTime() - 48 * 3600000).toISOString()} WHERE id = ${user.id}`;
    expect(await claim(user, referrer)).not.toBeNull();
  });
});
