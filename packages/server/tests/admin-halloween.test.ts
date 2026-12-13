import { beforeEach, afterEach, test, expect } from 'bun:test';
import { makeTestApp, startFakePanel, grantTestAdmin } from './helpers';
import { PUMPKINS, BONUS_PUMPKINS } from '@heliactyl/types/halloween';
import { claimPumpkin } from '../lib/rewards/halloween';
import { advanceBonusRitual, BONUS_RITUALS, claimBonusPumpkin } from '../lib/rewards/halloween-bonus';
let fixture: Awaited<ReturnType<typeof makeTestApp>>;
let panel: ReturnType<typeof startFakePanel>;
let admin: { token: string; userId: string };
beforeEach(async () => {
  panel = startFakePanel();
  fixture = await makeTestApp({ pterodactyl: panel.pterodactyl, jobs: { enabled: false } });
  const r = await fixture.app.request('/api/auth/register', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      username: 'admin_' + crypto.randomUUID().slice(0, 8),
      email: crypto.randomUUID() + '@example.com',
      password: 'TestPassword123!',
    }),
  });
  admin = await r.json();
  await grantTestAdmin(fixture, admin.userId, panel);
});
afterEach(async () => {
  await fixture.dispose();
  panel.stop();
});
function get(path = '', token = admin.token) {
  return fixture.app.request('/api/admin/halloween' + path, { headers: { authorization: 'Bearer ' + token } });
}
async function participant(id: string) {
  const c = fixture.db.client;
  await c`INSERT INTO users (id,username,email,discordId) VALUES (${id},${id},${id + '@example.com'},${id + '-discord'})`;
  await c`INSERT INTO tenants (id,name,ownerUserId,packageId,creditsCents) VALUES (${id + '-team'},${id + ' team'},${id},'free',0)`;
  return { id, discord: id + '-discord' };
}
const now = new Date('2026-10-27T00:00:00Z');
async function bonus(
  u: Awaited<ReturnType<typeof participant>>,
  id: (typeof BONUS_PUMPKINS)[number]['id'],
  collect = true,
) {
  for (const action of BONUS_RITUALS[id]) await advanceBonusRitual(fixture.db.client, u.id, u.discord, id, action, now);
  if (collect) await claimBonusPumpkin(fixture.db.client, u.id, u.discord, id, now);
}
async function seed() {
  const complete = await participant('complete');
  for (const p of PUMPKINS) await claimPumpkin(fixture.db.client, complete.id, complete.discord, p.id, now);
  for (const p of BONUS_PUMPKINS) await bonus(complete, p.id);
  const partial = await participant('partial');
  for (const p of PUMPKINS.slice(0, 2)) await claimPumpkin(fixture.db.client, partial.id, partial.discord, p.id, now);
  await bonus(partial, BONUS_PUMPKINS[0].id);
  await bonus(partial, BONUS_PUMPKINS[1].id, false);
  const deleted = await participant('deleted');
  await claimPumpkin(fixture.db.client, deleted.id, deleted.discord, PUMPKINS[0].id, now);
  await fixture.db.client`DELETE FROM users WHERE id=${deleted.id}`;
}
test('Halloween admin routes enforce the existing administrator guard for lists and details', async () => {
  expect((await get('', 'invalid')).status).toBe(403);
  await fixture.db.client`UPDATE users SET isAdmin=FALSE WHERE id=${admin.userId}`;
  expect((await get()).status).toBe(403);
  expect((await get('/players/anyone')).status).toBe(403);
  expect((await completeRequest('anyone', 'both', true)).status).toBe(403);
});
test('overview totals do not multiply joins and search or filters leave global totals intact', async () => {
  await seed();
  const response = await get();
  expect(response.status).toBe(200);
  const all = await response.json();
  expect(all.summary).toEqual({
    participants: 3,
    mainCompleted: 1,
    bonusCompleted: 1,
    mainCollected: 23,
    bonusCollected: 11,
    awardedCents: 165000,
  });
  expect(all.total).toBe(3);
  const complete = all.items.find((p: { id: string }) => p.id === 'complete');
  expect(complete).toMatchObject({ mainFound: 20, bonusFound: 10, bonusUnlocked: 10, awardedCents: 165000, rank: 1 });
  const filtered = await (await get('?q=partial&filter=in_progress')).json();
  expect(filtered.items).toHaveLength(1);
  expect(filtered.items[0]).toMatchObject({
    id: 'partial',
    mainFound: 2,
    bonusFound: 1,
    bonusUnlocked: 2,
    awardedCents: 0,
  });
  expect(filtered.summary).toEqual(all.summary);
  expect((await (await get('?filter=both_complete')).json()).total).toBe(1);
  expect((await (await get('?q=complete-discord')).json()).total).toBe(1);
  expect((await get('?filter=bad')).status).toBe(400);
});
test('collection detail distinguishes missing, revealed, found and paid; deleted identities remain reviewable', async () => {
  await seed();
  const detail = await (await get('/players/partial')).json();
  expect(detail.main).toHaveLength(20);
  expect(detail.bonus).toHaveLength(10);
  expect(detail.main.filter((p: { collectedAt: string | null }) => p.collectedAt)).toHaveLength(2);
  expect(detail.bonus.filter((p: { collectedAt: string | null }) => p.collectedAt)).toHaveLength(1);
  expect(detail.bonus.filter((p: { unlockedAt: string | null }) => p.unlockedAt)).toHaveLength(2);
  expect(detail.rewards).toEqual([]);
  const complete = await (await get('/players/complete')).json();
  expect(complete.rewards).toHaveLength(2);
  expect(
    complete.rewards.map((r: { amountCents: number }) => r.amountCents).toSorted((a: number, b: number) => a - b),
  ).toEqual([40000, 125000]);
  const deleted = await (await get('?q=deleted')).json();
  expect(deleted.items[0]).toMatchObject({ id: 'deleted', deleted: true, mainFound: 1 });
  expect((await get('/players/deleted')).status).toBe(200);
  expect((await get('/players/unknown')).status).toBe(404);
});
test('pagination stays bounded and returns the filtered total on empty pages', async () => {
  const c = fixture.db.client;
  for (let i = 0; i < 28; i++)
    await c`INSERT INTO halloween_players (identityKey,userId,rewardCents,bonusCents) VALUES (${`halloween-2026:discord:retained-${i}`},${`retained-${i}`},0,0)`;
  const second = await (await get('?page=2')).json();
  expect(second.page).toBe(2);
  expect(second.total).toBe(28);
  expect(second.items).toHaveLength(3);
  expect((await (await get('?page=100')).json()).total).toBe(28);
  expect((await (await get('?page=-5')).json()).page).toBe(1);
});

function completeRequest(
  userId: string,
  hunt: 'main' | 'bonus' | 'both',
  awardCredits: boolean,
  reason = 'Support completion after verification',
) {
  return fixture.app.request(`/api/admin/halloween/players/${userId}/complete`, {
    method: 'POST',
    headers: { authorization: `Bearer ${admin.token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ hunt, awardCredits, reason }),
  });
}
test('manual completion without payment fills both hunts, records an audit, and blocks later automatic payouts', async () => {
  const u = await participant('manual');
  expect((await completeRequest(u.id, 'both', false)).status).toBe(200);
  const detail = await (await get('/players/manual')).json();
  expect(detail.main.filter((p: { collectedAt: string | null }) => p.collectedAt)).toHaveLength(20);
  expect(detail.bonus.filter((p: { collectedAt: string | null }) => p.collectedAt)).toHaveLength(10);
  expect(detail.rewards.map((r: { amountCents: number }) => r.amountCents)).toEqual([0, 0]);
  expect((await fixture.db.client`SELECT rank FROM halloween_players WHERE userId=${u.id}`)[0].rank).toBeNull();
  expect((await claimPumpkin(fixture.db.client, u.id, u.discord, PUMPKINS[0].id, now)).awardedCents).toBe(0);
  expect((await claimBonusPumpkin(fixture.db.client, u.id, u.discord, BONUS_PUMPKINS[0].id, now)).awardedCents).toBe(0);
  expect(
    await fixture.db
      .client`SELECT * FROM wallet_transactions WHERE source IN ('halloween_reward','halloween_bonus_reward')`,
  ).toHaveLength(0);
  const logs = await fixture.db.client`SELECT metadata FROM audit_logs WHERE userId=${admin.userId}`;
  expect(
    logs.some((l: { metadata: string | object }) => JSON.stringify(l.metadata).includes('halloween.complete')),
  ).toBe(true);
});
test('staff can pay an unpaid completion later; concurrent retries pay only the standard 900 credits once', async () => {
  const u = await participant('latepaid');
  await completeRequest(u.id, 'both', false);
  const responses = await Promise.all(Array.from({ length: 6 }, () => completeRequest(u.id, 'both', true)));
  const results = await Promise.all(responses.map((r) => r.json()));
  expect(responses.every((r) => r.status === 200)).toBe(true);
  expect(results.reduce((n, r) => n + r.awardedCents, 0)).toBe(90000);
  expect(
    Number((await fixture.db.client`SELECT creditsCents FROM tenants WHERE id='latepaid-team'`)[0].creditsCents),
  ).toBe(90000);
  expect(
    await fixture.db
      .client`SELECT * FROM wallet_transactions WHERE source IN ('halloween_reward','halloween_bonus_reward')`,
  ).toHaveLength(2);
  const overview = await (await get('?q=latepaid')).json();
  expect(overview.items[0]).toMatchObject({ mainFound: 20, bonusFound: 10, awardedCents: 90000, rank: null });
});
test('manual finishers do not consume leaderboard positions or placement bonuses', async () => {
  const manual = await participant('manual-first');
  await completeRequest(manual.id, 'main', true);
  const organic = await participant('organic');
  let result;
  for (const p of PUMPKINS) result = await claimPumpkin(fixture.db.client, organic.id, organic.discord, p.id, now);
  expect(result).toMatchObject({ rank: 1, awardedCents: 125000 });
});
test('already paid original rewards are preserved and cannot be awarded a second time', async () => {
  await seed();
  const response = await completeRequest('complete', 'both', true);
  expect((await response.json()).awardedCents).toBe(0);
  const detail = await (await get('/players/complete')).json();
  expect(detail.rewards.reduce((n: number, r: { amountCents: number }) => n + r.amountCents, 0)).toBe(165000);
  expect((await fixture.db.client`SELECT rank FROM halloween_players WHERE userId='complete'`)[0].rank).toBe(1);
});
test('reward failures roll back completion; restriction and input checks protect payouts', async () => {
  const u = await participant('restricted');
  expect((await completeRequest(u.id, 'main', false, 'short')).status).toBe(400);
  await fixture.db.client`UPDATE users SET economyLocked=TRUE WHERE id=${u.id}`;
  expect((await completeRequest(u.id, 'both', true)).status).toBe(403);
  expect((await completeRequest(u.id, 'both', false)).status).toBe(200);
  await fixture.db.client`UPDATE users SET economyLocked=FALSE WHERE id=${u.id}`;
  const overflow = await participant('overflow');
  await fixture.db.client`UPDATE tenants SET creditsCents=9007199254740991 WHERE id='overflow-team'`;
  expect((await completeRequest(overflow.id, 'both', true)).status).toBe(400);
  expect(await fixture.db.client`SELECT * FROM halloween_players WHERE userId=${overflow.id}`).toHaveLength(0);
});
