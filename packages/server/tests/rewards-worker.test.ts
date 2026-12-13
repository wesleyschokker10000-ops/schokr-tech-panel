import { afterEach, beforeEach, expect, test } from 'bun:test';
import { makeTestApp } from './helpers';
import { startAfk } from '../lib/rewards/afk';
import { initializeAFKWorker } from '../modules/rewards/worker';
import type { LiveUpdateData } from '../lib/sse-broadcast';

let fixture: Awaited<ReturnType<typeof makeTestApp>>;
let worker: ReturnType<typeof initializeAFKWorker>;
let tenantId: string;
let updates: LiveUpdateData[];
beforeEach(async () => {
  fixture = await makeTestApp({ jobs: { enabled: false } });
  const userId = crypto.randomUUID();
  tenantId = crypto.randomUUID();
  const { client } = fixture.db;
  await client`INSERT INTO users ${client([{ id: userId }])}`;
  await client`INSERT INTO tenants ${client([{ id: tenantId, ownerUserId: userId, name: 'AFK', packageId: 'free', creditsCents: 100 }])}`;
  await client`INSERT INTO tenant_members ${client([{ tenantId, userId, role: 'owner' }])}`;
  await startAfk(client, userId, tenantId, Date.now() - 60_001);
  updates = [];
  fixture.services.sseBroadcaster.on('update', (event: LiveUpdateData) => updates.push(event));
  worker = initializeAFKWorker({
    config: fixture.config,
    db: fixture.db,
    broadcaster: fixture.services.sseBroadcaster,
  });
});
afterEach(async () => {
  await worker.stop();
  await fixture.dispose();
});
test('overlapping ticks award once and notify viewers of the committed balance', async () => {
  await Promise.all(Array.from({ length: 8 }, () => worker.tick()));
  expect((await fixture.db.client`SELECT creditsCents FROM tenants WHERE id = ${tenantId}`)[0].creditsCents).toBe(135);
  expect(await fixture.db.client`SELECT * FROM wallet_transactions`).toHaveLength(1);
  expect(updates).toEqual([{ type: 'credits_updated', tenantId, data: { tenantId, balanceCents: 135 } }]);
  await worker.tick();
  expect(updates).toHaveLength(1);
});
test('a ledger failure never publishes an uncommitted balance and a stopped worker cannot retry', async () => {
  await fixture.db.client.unsafe(
    "CREATE TRIGGER refuse_afk BEFORE INSERT ON wallet_transactions BEGIN SELECT RAISE(ABORT, 'ledger offline'); END",
  );
  await worker.tick();
  expect((await fixture.db.client`SELECT creditsCents FROM tenants WHERE id = ${tenantId}`)[0].creditsCents).toBe(100);
  expect(updates).toEqual([]);
  await worker.stop();
  await fixture.db.client.unsafe('DROP TRIGGER refuse_afk');
  await worker.tick();
  expect(await fixture.db.client`SELECT * FROM wallet_transactions`).toHaveLength(0);
});
