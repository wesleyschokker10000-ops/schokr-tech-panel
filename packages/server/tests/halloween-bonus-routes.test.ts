import { afterEach, beforeEach, expect, setSystemTime, spyOn, test } from 'bun:test';
import { Hono } from 'hono';
import { createHeliaDB, type HeliaDB } from '../db';
import type { ServerConfig } from '../../types';
import type { AppEnv } from '../lib/hono-env';
import router from '../modules/rewards/routes/halloween';
import { BONUS_PUMPKINS } from '@heliactyl/types/halloween';
import { BONUS_RITUALS, advanceBonusRitual, claimBonusPumpkin } from '../lib/rewards/halloween-bonus';
import { pumpkinTicket } from '../lib/rewards/halloween';

let db: HeliaDB, app: Hono<AppEnv>;
let member = true;
let discord: { mockRestore: () => void } | undefined;
const secret = 'test-only-bonus-secret';
beforeEach(async () => {
  setSystemTime(new Date('2026-10-25T12:00:00.000Z'));
  db = await createHeliaDB({ database: { url: 'sqlite://:memory:' } } as ServerConfig);
  await db.migrate();
  const client = db.client;
  await client`INSERT INTO users (id,discordId) VALUES ('collector','discord-collector')`;
  await client`INSERT INTO tenants (id,name,ownerUserId,packageId,creditsCents) VALUES ('personal','Personal team','collector','free',0)`;
  await client`INSERT INTO halloween_state (id,revision) VALUES ('halloween-2026',0)`;
  app = new Hono<AppEnv>();
  app.use('*', async (c, next) => {
    c.set('db', db);
    c.set('config', {
      security: { encryptionKey: secret, disableRateLimits: true },
      discord: { botToken: 'test', guildId: 'test' },
    } as ServerConfig);
    c.set('sessions', {
      verify: async (token: string) => (token === 'test' ? { userId: 'collector', id: 'session' } : null),
    } as AppEnv['Variables']['sessions']);
    await next();
  });
  app.onError((error, c) => c.json({ error: error.message }, (error as { status?: 400 | 403 | 409 }).status ?? 500));
  app.route('/api', router);
  member = true;
  discord = spyOn(globalThis, 'fetch').mockImplementation(
    Object.assign(async () => new Response('{}', { status: member ? 200 : 404 }), { preconnect: () => {} }),
  );
});
afterEach(async () => {
  setSystemTime();
  discord?.mockRestore();
  await db.client.close();
});
const base = '/api/user/halloween2026';
const post = (path: string, body: unknown, token = 'test') =>
  app.request(base + path, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
async function unlock(id: (typeof BONUS_PUMPKINS)[number]['id']) {
  for (const action of BONUS_RITUALS[id])
    await advanceBonusRitual(db.client, 'collector', 'discord-collector', id, action);
}
function ticket(id: string) {
  const expires = Date.now() + 60_000;
  return { id, expires, ticket: pumpkinTicket(secret, 'collector', id, expires) };
}
test('bonus routes require authentication; unfinished rituals cannot obtain or redeem tickets', async () => {
  expect((await post('/bonus/actions', { id: 'bonus-echo', action: 'variables' }, 'invalid')).status).toBe(401);
  expect((await post('/bonus/actions', { id: 'fake', action: 'variables' })).status).toBe(400);
  expect(await (await post('/encounters', { spot: 'bonus-echo' })).json()).toEqual({ items: [] });
  expect((await post('/claim', ticket('bonus-echo'))).status).toBe(409);
  expect(await db.client`SELECT * FROM halloween_bonus_progress`).toHaveLength(0);
});
test('valid ritual actions unlock signed user tickets; bonus progress stays out of the original collection', async () => {
  for (const action of BONUS_RITUALS['bonus-echo'])
    expect((await post('/bonus/actions', { id: 'bonus-echo', action })).status).toBe(200);
  const encounter = (await (await post('/encounters', { spot: 'bonus-echo' })).json()).items[0];
  expect(encounter.id).toBe('bonus-echo');
  expect(encounter.ticket).toHaveLength(64);
  expect((await post('/claim', { ...encounter, ticket: 'f'.repeat(64) })).status).toBe(400);
  expect((await post('/claim', encounter)).status).toBe(200);
  const status = await (await app.request(base, { headers: { Authorization: 'Bearer test' } })).json();
  expect(status.total).toBe(20);
  expect(status.found).toEqual([]);
  expect(status.completedAt).toBeNull();
  expect(status.bonus.found).toEqual(['bonus-echo']);
  expect(status.bonus.total).toBe(10);
});
test('Discord membership is required for the separate 400-credit payout and a retry pays once', async () => {
  for (const p of BONUS_PUMPKINS.slice(0, 9)) {
    await unlock(p.id);
    await claimBonusPumpkin(db.client, 'collector', 'discord-collector', p.id);
  }
  const id = BONUS_PUMPKINS[9].id;
  await unlock(id);
  const encounter = ticket(id);
  member = false;
  expect((await post('/claim', encounter)).status).toBe(403);
  expect(await db.client`SELECT * FROM reward_claims`).toHaveLength(0);
  member = true;
  expect((await (await post('/claim', encounter)).json()).awardedCents).toBe(40000);
  expect((await (await post('/claim', encounter)).json()).awardedCents).toBe(0);
  expect(Number((await db.client`SELECT creditsCents FROM tenants WHERE id='personal'`)[0].creditsCents)).toBe(40000);
});
