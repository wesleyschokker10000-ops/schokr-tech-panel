import { beforeEach, afterEach, describe, expect, test } from 'bun:test';
import { createHeliaDB, type HeliaDBClient } from '../db';
import type { ServerConfig } from '../../types';
import { BONUS_PUMPKINS, HALLOWEEN_2026, PUMPKINS } from '@heliactyl/types/halloween';
import { advanceBonusRitual, BONUS_RITUALS, claimBonusPumpkin } from '../lib/rewards/halloween-bonus';
import { claimPumpkin } from '../lib/rewards/halloween';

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
async function account(discordId: string = crypto.randomUUID()) {
  const id = crypto.randomUUID(),
    tenantId = crypto.randomUUID();
  await client`INSERT INTO users ${client([{ id, email: `${id}@example.com`, discordId, createdAt: now.toISOString() }])}`;
  await client`INSERT INTO tenants ${client([{ id: tenantId, name: 'Personal team', ownerUserId: id, packageId: 'free', creditsCents: 0, createdAt: now.toISOString() }])}`;
  return { id, tenantId, discordId };
}
type Player = Awaited<ReturnType<typeof account>>;
const act = (u: Player, id: string, action: string, at = now) =>
  advanceBonusRitual(client, u.id, u.discordId, id, action, at);
const claim = (u: Player, id: string) => claimBonusPumpkin(client, u.id, u.discordId, id, now);
async function unlock(u: Player, id: (typeof BONUS_PUMPKINS)[number]['id']) {
  for (const action of BONUS_RITUALS[id]) await act(u, id, action);
}
async function balance(u: Player) {
  return Number((await client`SELECT creditsCents FROM tenants WHERE id=${u.tenantId}`)[0].creditsCents);
}
async function nine(u: Player) {
  for (const p of BONUS_PUMPKINS.slice(0, 9)) {
    await unlock(u, p.id);
    await claim(u, p.id);
  }
  await unlock(u, BONUS_PUMPKINS[9].id);
}

describe('Optional Halloween ritual hunt', () => {
  test('all ten require the correct sequence, and direct claims cannot bypass it', async () => {
    const u = await account();
    for (const pumpkin of BONUS_PUMPKINS) {
      await expect(claim(u, pumpkin.id)).rejects.toThrow('ritual');
      const sequence = BONUS_RITUALS[pumpkin.id];
      for (const action of sequence.slice(0, -1)) expect((await act(u, pumpkin.id, action)).unlocked).toBe(false);
      expect((await act(u, pumpkin.id, sequence.at(-1)!)).unlocked).toBe(true);
    }
    expect(await balance(u)).toBe(0);
    expect(await client`SELECT * FROM halloween_pumpkins`).toHaveLength(0);
  });
  test('wrong turns and expired partial rituals reset; an unlocked pumpkin survives expiry', async () => {
    const u = await account(),
      id = 'bonus-echo';
    await act(u, id, 'variables');
    await act(u, id, 'wrong');
    expect((await act(u, id, 'startup')).unlocked).toBe(false);
    await act(u, id, 'variables');
    const later = new Date(now.getTime() + 16 * 60_000);
    expect((await act(u, id, 'startup', later)).unlocked).toBe(false);
    await unlock(u, id);
    expect((await act(u, id, 'wrong', later)).unlocked).toBe(true);
    expect((await claim(u, id)).found).toBe(1);
  });
  test('concurrent final clicks pay exactly 400 credits once, independently of the main hunt', async () => {
    const u = await account();
    await nine(u);
    const results = await Promise.all(Array.from({ length: 8 }, () => claim(u, BONUS_PUMPKINS[9].id)));
    expect(results.filter((r) => r.awardedCents)).toHaveLength(1);
    expect(await balance(u)).toBe(40000);
    expect(await client`SELECT * FROM reward_claims WHERE rewardType='halloween_2026_bonus'`).toHaveLength(1);
    expect(await client`SELECT * FROM wallet_transactions WHERE source='halloween_bonus_reward'`).toHaveLength(1);
    expect((await client`SELECT completedAt FROM halloween_players`)[0].completedAt).toBeNull();
    for (const p of PUMPKINS) await claimPumpkin(client, u.id, u.discordId, p.id, now);
    expect(await balance(u)).toBe(165000);
    expect((await client`SELECT rank FROM halloween_players`)[0].rank).toBe(1);
  });
  test('existing main-hunt finishers can earn the optional reward without changing their rank', async () => {
    const u = await account();
    for (const p of PUMPKINS) await claimPumpkin(client, u.id, u.discordId, p.id, now);
    await nine(u);
    await claim(u, BONUS_PUMPKINS[9].id);
    expect(await balance(u)).toBe(165000);
    expect((await client`SELECT rank FROM halloween_players`)[0].rank).toBe(1);
    expect(await client`SELECT * FROM halloween_pumpkins`).toHaveLength(20);
  });
  test('economy locks and payout failures roll back the final bonus pumpkin', async () => {
    const u = await account();
    await nine(u);
    await client`UPDATE users SET economyLocked=TRUE WHERE id=${u.id}`;
    await expect(claim(u, BONUS_PUMPKINS[9].id)).rejects.toThrow('not eligible');
    await client`UPDATE users SET economyLocked=FALSE WHERE id=${u.id}`;
    await client`UPDATE tenants SET creditsCents=9007199254740991 WHERE id=${u.tenantId}`;
    await expect(claim(u, BONUS_PUMPKINS[9].id)).rejects.toThrow();
    expect(await client`SELECT * FROM halloween_bonus_progress WHERE collectedAt IS NOT NULL`).toHaveLength(9);
    expect(await client`SELECT * FROM reward_claims`).toHaveLength(0);
    await client`UPDATE tenants SET creditsCents=0 WHERE id=${u.tenantId}`;
    expect((await claim(u, BONUS_PUMPKINS[9].id)).awardedCents).toBe(40000);
  });
  test('accounts cannot share unlocks, swap Discord identity or recycle a deleted account', async () => {
    const u = await account(),
      other = await account();
    await unlock(u, 'bonus-echo');
    await expect(claim(other, 'bonus-echo')).rejects.toThrow('ritual');
    await client`DELETE FROM users WHERE id=${u.id}`;
    const replacement = await account(u.discordId);
    await expect(act(replacement, 'bonus-echo', 'variables')).rejects.toThrow('already participates');
    await act(other, 'bonus-echo', 'variables');
    await client`UPDATE users SET discordId='changed' WHERE id=${other.id}`;
    await expect(act({ ...other, discordId: 'changed' }, 'bonus-echo', 'variables')).rejects.toThrow(
      'already participates',
    );
  });
  test('unknown ids and actions never unlock; the event window is enforced', async () => {
    const u = await account();
    await expect(act(u, 'fake', 'variables')).rejects.toThrow('Unknown');
    await expect(act(u, 'bonus-echo', 'variables', new Date(HALLOWEEN_2026.endsAt))).rejects.toThrow('not active');
    await expect(
      claimBonusPumpkin(client, u.id, u.discordId, 'bonus-echo', new Date(HALLOWEEN_2026.endsAt)),
    ).rejects.toThrow('not active');
    for (let i = 0; i < 5; i++) expect((await act(u, 'bonus-echo', 'fake')).unlocked).toBe(false);
  });
});
