import { afterEach, beforeEach, expect, test } from 'bun:test';
import { createHeliaDB, type HeliaDBClient } from '../db';
import type { ServerConfig } from '../../types';
import { HALLOWEEN_ROUNDS, HALLOWEEN_2026 } from '@heliactyl/types/halloween';
import type { HalloweenRoundId } from '@heliactyl/types/halloween';
import { roundStatus, submitRoundAnswer, type RoundMaterial } from '../lib/rewards/halloween-rounds';
let client: HeliaDBClient;
const material: RoundMaterial = {
  round2: Array.from({ length: 10 }, (_, i) => ({
    title: 'Test stage ' + i,
    text: 'Solve this test inscription ' + i,
    answer: 'TESTKEY' + i,
  })),
  round3: Array.from({ length: 10 }, (_, i) => ({
    title: 'Final stage ' + i,
    text: 'Solve the final inscription ' + i,
    answer: 'FINALKEY' + i,
  })),
};
const open = new Date('2026-10-31T13:00:00.000Z');
beforeEach(async () => {
  const db = await createHeliaDB({ database: { url: 'sqlite://:memory:' } } as ServerConfig);
  await db.migrate();
  client = db.client;
  await client`INSERT INTO halloween_state (id,revision) VALUES ('halloween-2026',0)`;
});
afterEach(async () => {
  await client.close();
});
async function account(discord: string = crypto.randomUUID()) {
  const id = crypto.randomUUID(),
    teamId = crypto.randomUUID();
  await client`INSERT INTO users (id,username,email,discordId) VALUES (${id},${'hunter-' + id},${id + '@example.com'},${discord})`;
  await client`INSERT INTO tenants (id,name,ownerUserId,packageId,creditsCents) VALUES (${teamId},'Personal team',${id},'free',0)`;
  return { id, teamId, discord };
}
type Player = Awaited<ReturnType<typeof account>>;
const submit = (
  u: Player,
  stage: number,
  id: HalloweenRoundId = 'round2',
  answer = material[id][stage].answer,
  now = open,
) => submitRoundAnswer(client, u.id, u.discord, id, stage, answer, material, now);
async function nine(u: Player, id: HalloweenRoundId = 'round2') {
  for (let i = 0; i < 9; i++) await submit(u, i, id);
}
test('countdowns disclose no puzzle or solved key before their exact GMT opening times', async () => {
  const u = await account();
  for (const round of HALLOWEEN_ROUNDS) {
    const before = new Date(Date.parse(round.startsAt) - 1);
    const status = await roundStatus(client, u.id, material, before),
      row = status.rounds.find((r) => r.id === round.id)!;
    expect(row.state).toBe('scheduled');
    expect(row.clue).toBeNull();
    expect(row.solvedKeys).toEqual([]);
    await expect(submit(u, 0, round.id, material[round.id][0].answer, before)).rejects.toThrow('not open');
    expect((await submit(u, 0, round.id, material[round.id][0].answer, new Date(round.startsAt))).correct).toBe(true);
  }
});
test('wrong keys and stage skipping cannot advance; only the current inscription is disclosed', async () => {
  const u = await account();
  expect((await submit(u, 0, 'round2', 'WRONGKEY')).correct).toBe(false);
  await expect(submit(u, 9)).rejects.toThrow('progress changed');
  expect(await client`SELECT * FROM halloween_round_players`).toHaveLength(0);
  await submit(u, 0);
  const status = await roundStatus(client, u.id, material, open),
    row = status.rounds[0];
  expect(row.stage).toBe(1);
  expect(row.clue?.title).toBe('Test stage 1');
  expect(row.solvedKeys).toEqual(['TESTKEY0']);
  expect(JSON.stringify(row)).not.toContain('TESTKEY1');
  expect(JSON.stringify(row)).not.toContain('Test stage 2');
});
test('simultaneous finishers and repeated final submissions award the 2500-credit prize exactly once', async () => {
  const users = await Promise.all(Array.from({ length: 4 }, () => account()));
  for (const u of users) await nine(u);
  const results = await Promise.all(users.map((u) => submit(u, 9)));
  expect(results.map((r) => r.rank).toSorted((a, b) => Number(a) - Number(b))).toEqual([1, 2, 3, 4]);
  expect(results.reduce((n, r) => n + r.awardedCents, 0)).toBe(250000);
  const again = await Promise.all(Array.from({ length: 5 }, () => submit(users[0], 9)));
  expect(again.every((r) => r.awardedCents === 0)).toBe(true);
  expect(await client`SELECT * FROM wallet_transactions WHERE source='halloween_round_reward'`).toHaveLength(1);
  expect(Number((await client`SELECT SUM(creditsCents) AS amount FROM tenants`)[0].amount)).toBe(250000);
  expect(await client`SELECT * FROM reward_claims WHERE rewardType='halloween_2026_round2'`).toHaveLength(4);
});
test('the final round has its own 5000-credit prize and its own progress', async () => {
  const u = await account();
  await nine(u);
  await submit(u, 9);
  await nine(u, 'round3');
  expect((await submit(u, 9, 'round3')).awardedCents).toBe(500000);
  expect(Number((await client`SELECT creditsCents FROM tenants WHERE id=${u.teamId}`)[0].creditsCents)).toBe(750000);
});
test('a failed payout preserves the last seal and leaves the first-finisher prize available', async () => {
  const u = await account();
  await nine(u);
  await client`UPDATE tenants SET creditsCents=9007199254740991 WHERE id=${u.teamId}`;
  await expect(submit(u, 9)).rejects.toThrow();
  expect((await client`SELECT stage,rank FROM halloween_round_players WHERE userId=${u.id}`)[0]).toMatchObject({
    stage: 9,
    rank: null,
  });
  expect(await client`SELECT * FROM reward_claims`).toHaveLength(0);
  const other = await account();
  await nine(other);
  expect((await submit(other, 9)).awardedCents).toBe(250000);
});
test('identity recycling and account restrictions cannot claim or resume round rewards', async () => {
  const u = await account();
  await submit(u, 0);
  await client`UPDATE users SET economyLocked=TRUE WHERE id=${u.id}`;
  await expect(submit(u, 1)).rejects.toThrow('not eligible');
  await client`DELETE FROM users WHERE id=${u.id}`;
  const replacement = await account(u.discord);
  await expect(submit(replacement, 0)).rejects.toThrow('another identity');
  expect(await client`SELECT * FROM halloween_players`).toHaveLength(1);
});
test('event expiry and missing private material never reveal or accept a live challenge', async () => {
  const u = await account();
  await expect(submit(u, 0, 'round2', 'TESTKEY0', new Date(HALLOWEEN_2026.endsAt))).rejects.toThrow('not open');
  const status = await roundStatus(client, u.id, null, open);
  expect(status.rounds.every((r) => r.state === 'unavailable' && r.clue === null)).toBe(true);
});
