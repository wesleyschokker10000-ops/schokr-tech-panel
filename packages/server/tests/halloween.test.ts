import { beforeEach, afterEach, describe, expect, test } from 'bun:test';
import { createHeliaDB, type HeliaDBClient } from '../db';
import type { ServerConfig } from '../../types';
import { HALLOWEEN_2026, PUMPKINS } from '@heliactyl/types/halloween';
import { claimPumpkin, halloweenActive, pumpkinTicket, validPumpkinTicket } from '../lib/rewards/halloween';
let client: HeliaDBClient;
const now = new Date('2026-10-27T12:00:00Z');
beforeEach(async () => {
  const db = await createHeliaDB({ database: { url: 'sqlite://:memory:' } } as ServerConfig);
  await db.migrate();
  client = db.client;
  await client`INSERT INTO halloween_state ${client([{ id: HALLOWEEN_2026.id, revision: 0 }])}`;
});
afterEach(async () => {
  await client.close();
});
async function account(discordId = crypto.randomUUID()) {
  const id = crypto.randomUUID(),
    tenantId = crypto.randomUUID();
  await client`INSERT INTO users ${client([{ id, email: `${id}@example.com`, discordId, createdAt: now.toISOString() }])}`;
  await client`INSERT INTO tenants ${client([{ id: tenantId, name: 'Personal team', ownerUserId: id, packageId: 'free', creditsCents: 0, createdAt: now.toISOString() }])}`;
  return { id, tenantId, discordId };
}
const claim = (u: Awaited<ReturnType<typeof account>>, i: number) =>
  claimPumpkin(client, u.id, u.discordId, PUMPKINS[i].id, now);
async function nineteen(u: Awaited<ReturnType<typeof account>>) {
  for (let i = 0; i < 19; i++) await claim(u, i);
}
async function balance(u: Awaited<ReturnType<typeof account>>) {
  return Number((await client`SELECT creditsCents FROM tenants WHERE id=${u.tenantId}`)[0].creditsCents);
}
describe('Halloween reward integrity', () => {
  test('simultaneous final clicks award once with durable ledger provenance', async () => {
    const u = await account();
    await nineteen(u);
    const results = await Promise.all(Array.from({ length: 8 }, () => claim(u, 19)));
    expect(results.filter((r) => r.awardedCents)).toHaveLength(1);
    expect(await balance(u)).toBe(125000);
    expect(await client`SELECT * FROM halloween_pumpkins`).toHaveLength(20);
    expect(await client`SELECT * FROM wallet_transactions WHERE source='halloween_reward'`).toHaveLength(1);
    expect(await client`SELECT * FROM reward_claims`).toHaveLength(1);
  });
  test('concurrent finishers get unique ranks and the correct bonuses', async () => {
    const users = await Promise.all(Array.from({ length: 4 }, () => account()));
    for (const u of users) await nineteen(u);
    const results = await Promise.all(users.map((u) => claim(u, 19)));
    expect(results.map((r) => r.rank).toSorted((a, b) => Number(a) - Number(b))).toEqual([1, 2, 3, 4]);
    expect(results.map((r) => r.awardedCents).toSorted((a, b) => b - a)).toEqual([125000, 100000, 75000, 50000]);
  });
  test('deleting an account cannot reuse a Discord identity', async () => {
    const u = await account();
    await nineteen(u);
    await claim(u, 19);
    await client`DELETE FROM users WHERE id=${u.id}`;
    const replacement = await account(u.discordId);
    await expect(claim(replacement, 0)).rejects.toThrow('already participates');
    expect(await balance(replacement)).toBe(0);
  });
  test('changing Discord identity cannot restart a collection', async () => {
    const u = await account();
    await claim(u, 0);
    const next = crypto.randomUUID();
    await client`UPDATE users SET discordId=${next} WHERE id=${u.id}`;
    await expect(claim({ ...u, discordId: next }, 1)).rejects.toThrow('already participates');
  });
  test('economy restrictions prevent completion without losing earlier progress', async () => {
    const u = await account();
    await nineteen(u);
    await client`UPDATE users SET economyLocked=TRUE WHERE id=${u.id}`;
    await expect(claim(u, 19)).rejects.toThrow('not eligible');
    expect(await balance(u)).toBe(0);
    expect(await client`SELECT * FROM halloween_pumpkins`).toHaveLength(19);
    await client`UPDATE users SET economyLocked=FALSE WHERE id=${u.id}`;
    expect((await claim(u, 19)).awardedCents).toBe(125000);
  });
  test('a failed payout rolls back the final pumpkin, rank and reward claim', async () => {
    const u = await account();
    await nineteen(u);
    await client`UPDATE tenants SET creditsCents=9007199254740991 WHERE id=${u.tenantId}`;
    await expect(claim(u, 19)).rejects.toThrow();
    expect(await client`SELECT * FROM halloween_pumpkins`).toHaveLength(19);
    expect((await client`SELECT completedAt FROM halloween_players`)[0].completedAt).toBeNull();
    expect(await client`SELECT * FROM reward_claims`).toHaveLength(0);
  });
  test('invalid pumpkins and dates are rejected; rewards go to an owned team', async () => {
    const u = await account();
    await expect(claimPumpkin(client, u.id, u.discordId, 'fake', now)).rejects.toThrow('Unknown pumpkin');
    expect(halloweenActive(new Date(HALLOWEEN_2026.startsAt))).toBe(true);
    expect(halloweenActive(new Date(HALLOWEEN_2026.endsAt))).toBe(false);
    await expect(
      claimPumpkin(client, u.id, u.discordId, PUMPKINS[0].id, new Date(HALLOWEEN_2026.endsAt)),
    ).rejects.toThrow('not active');
    await nineteen(u);
    expect((await claim(u, 19)).tenantId).toBe(u.tenantId);
  });
  test('tickets reject tampering, other users, other pumpkins and expiry', () => {
    const at = now.getTime(),
      expires = at + 60000,
      token = pumpkinTicket('secret', 'alice', 'ember', expires);
    expect(validPumpkinTicket('secret', 'alice', 'ember', expires, token, at)).toBe(true);
    for (const [secret, user, pumpkin] of [
      ['other', 'alice', 'ember'],
      ['secret', 'bob', 'ember'],
      ['secret', 'alice', 'wick'],
    ])
      expect(validPumpkinTicket(secret, user, pumpkin, expires, token, at)).toBe(false);
    expect(validPumpkinTicket('secret', 'alice', 'ember', expires, token, expires + 1)).toBe(false);
    expect(validPumpkinTicket('secret', 'alice', 'ember', expires, 'bad', at)).toBe(false);
  });
});
