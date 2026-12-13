import { afterEach, describe, expect, test, spyOn } from 'bun:test';
import { randomUUID } from 'node:crypto';
import Stripe from 'stripe';
import { S3Client, HeadObjectCommand, CopyObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { createHeliaDB, type HeliaDBClient } from '../db';
import { makeTestConfig } from './helpers';
import { getTeamPlan, getTeamPackage, snapshotPool, subscriptionActive } from '../lib/plus';
import { getPlusLocationGrace, reconcilePlusLocationAccess, startPlusLocationGrace } from '../lib/plus-location';
import { syncSubscription } from '../lib/billing/subscriptions';
import { createTeamSnapshot, syncTeamSnapshots, deleteTeamSnapshot, type TeamSnapshot } from '../lib/team-snapshots';
import { CLOUD_SNAPSHOT_PREFIX } from '../lib/servers/constants';
import type { TenantServerRow } from '../lib/servers/queries';
import type { PteroClient } from '../lib/ptero';

const restorers: Array<() => void> = [];
afterEach(() => {
  while (restorers.length) restorers.pop()!();
});
async function setup() {
  const cfg = await makeTestConfig();
  const db = await createHeliaDB(cfg);
  await db.migrate();
  const client = db.client;
  const user = randomUUID(),
    tenant = randomUUID();
  await client`INSERT INTO users (id, email, username) VALUES (${user}, ${`${user}@test.invalid`}, ${user})`;
  await client`INSERT INTO tenants (id, name, ownerUserId, packageId, stripeCustomerId) VALUES (${tenant}, 'Test team', ${user}, ${cfg.packages!.defaultPackage}, 'cus_team')`;
  const server = {
    id: randomUUID(),
    tenantId: tenant,
    name: 'Source server',
    pteroServerId: 1,
    pteroIdentifier: 'source12',
    eggId: 1,
    dockerImage: 'test',
    memoryMb: 1024,
    diskMb: 1024,
    cpuPercent: 100,
    locationId: 1,
    extraAllocationSlots: 0,
    snapshotSlots: 5,
    createdAt: new Date().toISOString(),
  } satisfies TenantServerRow;
  await client`INSERT INTO servers ${client([server])}`;
  return { client, cfg, tenant, server };
}
async function setPlan(client: HeliaDBClient, tenant: string, status = 'active') {
  const expiry = new Date(Date.now() + 86400000).toISOString();
  await client`INSERT INTO team_subscriptions (tenantId, status, paidUntil) VALUES (${tenant}, ${status}, ${expiry}) ON CONFLICT(tenantId) DO UPDATE SET status = ${status}, paidUntil = ${expiry}`;
}
function storage() {
  for (const [key, value] of Object.entries({
    SNAPSHOT_S3_ENDPOINT: 'https://snapshot.test.invalid',
    SNAPSHOT_S3_BUCKET: 'test',
    SNAPSHOT_S3_ACCESS_KEY_ID: 'fake',
    SNAPSHOT_S3_SECRET_ACCESS_KEY: 'fake',
  })) {
    const old = process.env[key];
    process.env[key] = value;
    restorers.push(() => {
      if (old === undefined) delete process.env[key];
      else process.env[key] = old;
    });
  }
  const commands: string[] = [];
  const mock = spyOn(S3Client.prototype, 'send').mockImplementation(async (command: unknown) => {
    if (command instanceof HeadObjectCommand) return { ContentLength: 1024, ETag: 'etag' };
    if (command instanceof CopyObjectCommand || command instanceof DeleteObjectCommand) {
      commands.push(command.constructor.name);
      return {};
    }
    throw new Error('Unexpected S3 operation');
  });
  restorers.push(() => mock.mockRestore());
  return commands;
}
function panel() {
  const backups: Array<{
    uuid: string;
    name: string;
    bytes: number;
    createdAt: string;
    completedAt: string | null;
    sha256Hash: string | null;
  }> = [];
  const ptero = {
    listServerBackups: async () => backups,
    createServerBackup: async (_: string, body: { name: string }) => {
      const backup = {
        uuid: randomUUID(),
        name: body.name,
        bytes: 1024,
        createdAt: new Date().toISOString(),
        completedAt: null as string | null,
        sha256Hash: null,
      };
      backups.push(backup);
      return backup;
    },
    getServerDetails: async () => ({
      raw: { attributes: { allocation: 1, feature_limits: { backups: 100, allocations: 1, databases: 0 } } },
    }),
    updateServerBuild: async () => {},
    getServerBackupDownloadUrl: async (_: string, uuid: string) =>
      `https://snapshot.test.invalid/test/source/${uuid}.tar.gz?signature=fake`,
    deleteServerBackup: async (_: string, uuid: string) => {
      const i = backups.findIndex((b) => b.uuid === uuid);
      if (i >= 0) backups.splice(i, 1);
    },
  } as unknown as PteroClient;
  return { ptero, backups };
}

describe('Team Plus entitlements', () => {
  test('only paid, unexpired active periods grant benefits', () => {
    const paidUntil = new Date(Date.now() + 10000).toISOString();
    expect(subscriptionActive({ status: 'active', paidUntil })).toBe(true);
    for (const status of ['incomplete', 'trialing', 'canceled', 'unpaid'])
      expect(subscriptionActive({ status, paidUntil })).toBe(false);
    expect(subscriptionActive({ status: 'active', paidUntil: new Date(0).toISOString() })).toBe(false);
    expect(subscriptionActive({ status: 'active', paidUntil: null })).toBe(false);
  });
  test('included resources never mutate purchased balances on downgrade', async () => {
    const { client, cfg, tenant } = await setup();
    const free = await getTeamPackage(client, cfg, tenant, cfg.packages!.defaultPackage);
    await client`UPDATE tenants SET extraMemoryMb = 700, extraAllocationSlots = 4, availableAllocationSlots = 4 WHERE id = ${tenant}`;
    await setPlan(client, tenant);
    const plus = await getTeamPackage(client, cfg, tenant, cfg.packages!.defaultPackage);
    expect(plus.memoryMb - free.memoryMb).toBe(4096);
    expect(plus.diskMb - free.diskMb).toBe(20480);
    expect(plus.cpuPercent - free.cpuPercent).toBe(100);
    expect(plus.serverSlots - free.serverSlots).toBe(2);
    expect((await snapshotPool(client, tenant)).limit).toBe(20);
    await setPlan(client, tenant, 'canceled');
    expect((await getTeamPlan(client, tenant)).plus).toBe(false);
    const [row] = await client`SELECT extraMemoryMb, availableAllocationSlots FROM tenants WHERE id = ${tenant}`;
    expect(Number(row.extraMemoryMb)).toBe(700);
    expect(Number(row.availableAllocationSlots)).toBe(4);
    expect((await snapshotPool(client, tenant)).limit).toBe(5);
  });
  test('migrates paid snapshot slots once and keeps them after source deletion', async () => {
    const { client, tenant, server } = await setup();
    expect((await snapshotPool(client, tenant)).limit).toBe(5);
    await client`UPDATE servers SET snapshotSlots = 8 WHERE id = ${server.id}`;
    expect((await snapshotPool(client, tenant)).limit).toBe(5);
    await client`DELETE FROM servers WHERE id = ${server.id}`;
    expect((await snapshotPool(client, tenant)).limit).toBe(5);
  });
});

test('subscription retries and unpaid renewals cannot extend paid access', async () => {
  const { client, tenant } = await setup();
  const end = Math.floor(Date.now() / 1000) + 86400;
  const state = {
    id: 'sub_plus',
    metadata: { application: 'altare-console', plan: 'plus', tenantId: tenant },
    customer: 'cus_team',
    status: 'active',
    cancel_at_period_end: false,
    latest_invoice: { status: 'paid', amount_paid: 799 },
    items: {
      data: [
        {
          quantity: 1,
          current_period_end: end,
          price: { lookup_key: 'altare_plus_team_usd_monthly_v1', currency: 'usd', unit_amount: 799 },
        },
      ],
    },
  };
  const stripe = { subscriptions: { retrieve: async () => state } } as unknown as Stripe;
  await syncSubscription(client, stripe, 'sub_plus');
  const paid = await getTeamPlan(client, tenant);
  expect(paid.plus).toBe(true);
  await syncSubscription(client, stripe, 'sub_plus');
  expect((await getTeamPlan(client, tenant)).paidUntil).toBe(paid.paidUntil);
  state.status = 'past_due';
  state.latest_invoice.status = 'open';
  state.latest_invoice.amount_paid = 0;
  state.items.data[0].current_period_end += 2592000;
  await syncSubscription(client, stripe, 'sub_plus');
  expect((await getTeamPlan(client, tenant)).paidUntil).toBe(paid.paidUntil);
  state.status = 'canceled';
  await syncSubscription(client, stripe, 'sub_plus');
  expect((await getTeamPlan(client, tenant)).plus).toBe(false);
  state.customer = 'cus_attacker';
  await expect(syncSubscription(client, stripe, 'sub_plus')).rejects.toThrow('does not match');
});

describe('Durable team snapshots', () => {
  test('archives once, survives deletion, and releases offsite storage explicitly', async () => {
    const commands = storage();
    const { client, tenant, server } = await setup();
    const { ptero, backups } = panel();
    const created = await createTeamSnapshot(client, ptero, server);
    expect(backups[0].name).toBe(`${CLOUD_SNAPSHOT_PREFIX}${created.id}`);
    backups[0].completedAt = new Date().toISOString();
    await syncTeamSnapshots(client, ptero, server);
    await syncTeamSnapshots(client, ptero, server);
    expect(commands.filter((c) => c === 'CopyObjectCommand')).toHaveLength(1);
    await client`DELETE FROM servers WHERE id = ${server.id}`;
    const [retained] = await client<TeamSnapshot[]>`SELECT * FROM team_snapshots WHERE id = ${created.id}`;
    expect(retained.serverId).toBeNull();
    expect(retained.status).toBe('completed');
    expect(retained.objectKey).toBe(`team-snapshots/${tenant}/${created.id}.tar.gz`);
    expect((await snapshotPool(client, tenant)).used).toBe(1);
    await deleteTeamSnapshot(client, ptero, retained);
    expect((await snapshotPool(client, tenant)).used).toBe(0);
    expect(commands).toContain('DeleteObjectCommand');
  });
  test('simultaneous server requests cannot exceed the shared capacity', async () => {
    storage();
    const { client, tenant, server } = await setup();
    const { ptero } = panel();
    await snapshotPool(client, tenant);
    await client`UPDATE team_snapshot_pools SET slots = 1 WHERE tenantId = ${tenant}`;
    const other = { ...server, id: randomUUID(), pteroServerId: 2, pteroIdentifier: 'other123' };
    await client`INSERT INTO servers ${client([other])}`;
    const results = await Promise.allSettled([
      createTeamSnapshot(client, ptero, server),
      createTeamSnapshot(client, ptero, other),
    ]);
    expect(results.filter((v) => v.status === 'fulfilled')).toHaveLength(1);
    expect((await snapshotPool(client, tenant)).used).toBe(1);
  });
});

describe('Team plan API boundaries', () => {
  test('protects billing and snapshots from nonmembers and server-scoped roles', async () => {
    const { makeTestApp } = await import('./helpers');
    const fixture = await makeTestApp();
    const client = fixture.db.client;
    async function register() {
      const name = `p${randomUUID().replaceAll('-', '').slice(0, 10)}`;
      const response = await fixture.app.request('/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: `${name}@test.invalid`, username: name, password: 'Str0ngPassword!' }),
      });
      expect(response.status).toBe(201);
      const { token } = (await response.json()) as { token: string };
      const teams = (await (
        await fixture.app.request('/tenants', { headers: { Authorization: `Bearer ${token}` } })
      ).json()) as { items: Array<{ id: string }> };
      return { token, tenant: teams.items[0].id };
    }
    const a = await register(),
      b = await register();
    for (const path of ['plan', 'billing/plan', 'billing/invoices', 'extra-resources', 'snapshots']) {
      const response = await fixture.app.request(`/tenants/${a.tenant}/${path}`, {
        headers: { Authorization: `Bearer ${b.token}` },
      });
      expect(response.status).toBe(403);
    }
    const [user] = await client`SELECT ownerUserId FROM tenants WHERE id = ${b.tenant}`;
    const role = randomUUID();
    await client`INSERT INTO tenant_roles (id,tenantId,name,permissions,serverIds) VALUES (${role},${a.tenant},'Scoped',${JSON.stringify(['servers:view', 'servers:snapshots'])},${JSON.stringify(['one-server'])})`;
    await client`INSERT INTO tenant_members (tenantId,userId,role) VALUES (${a.tenant},${user.ownerUserId},${`role:${role}`})`;
    for (const path of ['snapshots', 'extra-resources'])
      expect(
        (await fixture.app.request(`/tenants/${a.tenant}/${path}`, { headers: { Authorization: `Bearer ${b.token}` } }))
          .status,
      ).toBe(403);
    expect(
      (
        await fixture.app.request(`/tenants/${a.tenant}/billing/subscribe`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${b.token}` },
        })
      ).status,
    ).toBe(403);
  });
  test('quotes discounted prices and charges the same discounted amount', async () => {
    const { makeTestApp } = await import('./helpers');
    const fixture = await makeTestApp();
    const client = fixture.db.client;
    const name = `p${randomUUID().replaceAll('-', '').slice(0, 10)}`;
    const response = await fixture.app.request('/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: `${name}@test.invalid`, username: name, password: 'Str0ngPassword!' }),
    });
    const { token } = (await response.json()) as { token: string };
    const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
    const teams = (await (await fixture.app.request('/tenants', { headers })).json()) as {
      items: Array<{ id: string }>;
    };
    const tenant = teams.items[0].id;
    const free = (await (await fixture.app.request(`/tenants/${tenant}/store/prices`, { headers })).json()) as {
      prices: { memoryMb: number };
    };
    await client`UPDATE tenants SET creditsCents = 1000000 WHERE id = ${tenant}`;
    await setPlan(client, tenant);
    const plus = (await (await fixture.app.request(`/tenants/${tenant}/store/prices`, { headers })).json()) as {
      prices: { memoryMb: number };
    };
    expect(plus.prices.memoryMb).toBe(free.prices.memoryMb * 0.8);
    const cost = Math.round(plus.prices.memoryMb * 1024);
    const bought = await fixture.app.request(`/tenants/${tenant}/store/purchase`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ memoryMb: 1024, diskMb: 0, cpuPercent: 0, serverSlots: 0, expectedCostCents: cost }),
    });
    expect(bought.status).toBe(200);
    const [team] = await client`SELECT creditsCents, extraMemoryMb FROM tenants WHERE id = ${tenant}`;
    expect(Number(team.creditsCents)).toBe(1000000 - cost);
    expect(Number(team.extraMemoryMb)).toBe(1024);
    const allocationPurchase = await fixture.app.request(`/tenants/${tenant}/store/allocation-slots`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ quantity: 1 }),
    });
    expect(allocationPurchase.status).toBe(409);
  });
});

test('pending snapshots cannot be deleted accidentally, but explicit discard releases them', async () => {
  const { client, server, tenant } = await setup();
  const { ptero } = panel();
  const created = await createTeamSnapshot(client, ptero, server);
  const [snapshot] = await client<TeamSnapshot[]>`SELECT * FROM team_snapshots WHERE id = ${created.id}`;
  await expect(deleteTeamSnapshot(client, ptero, snapshot)).rejects.toThrow('Wait for this snapshot');
  expect((await snapshotPool(client, tenant)).used).toBe(1);
  await deleteTeamSnapshot(client, ptero, snapshot, true);
  expect((await snapshotPool(client, tenant)).used).toBe(0);
});

test('Plus AFK awards are boosted once and recorded with the same ledger amount', async () => {
  const { client, tenant } = await setup();
  const [team] = await client`SELECT ownerUserId FROM tenants WHERE id = ${tenant}`;
  await client`INSERT INTO tenant_members (tenantId,userId,role) VALUES (${tenant},${team.ownerUserId},'owner')`;
  await setPlan(client, tenant);
  const { startAfk, accrueAfk } = await import('../lib/rewards/afk');
  const { AFK_INTERVAL_MS, afkAward } = await import('@heliactyl/economy');
  const now = Date.now();
  await startAfk(client, String(team.ownerUserId), tenant, now);
  expect(await accrueAfk(client, now + AFK_INTERVAL_MS)).toBe(1);
  expect(await accrueAfk(client, now + AFK_INTERVAL_MS)).toBe(0);
  const [wallet] = await client`SELECT creditsCents FROM tenants WHERE id = ${tenant}`;
  const [claim] = await client`SELECT amountCents FROM reward_claims WHERE tenantId = ${tenant}`;
  expect(Number(wallet.creditsCents)).toBe(Math.round(afkAward(1) * 1.3));
  expect(Number(claim.amountCents)).toBe(Number(wallet.creditsCents));
});

describe('Plus-only location grace', () => {
  test('gives seven days to move or delete, then suspends and restores with Plus', async () => {
    const { client, tenant, server } = await setup();
    await client`INSERT INTO location_access ${client([{ locationId: 1, plusOnly: true }])}`;
    const calls: Array<{ id: number; suspended: boolean }> = [];
    const ptero = {
      setServerSuspended: async (id: number, suspended: boolean) => {
        calls.push({ id, suspended });
      },
    } as unknown as PteroClient;

    const started = await reconcilePlusLocationAccess(client, ptero, tenant);
    expect(started.active).toBe(true);
    expect(started.servers.map((row) => row.id)).toEqual([server.id]);
    expect(new Date(started.graceUntil!).getTime() - Date.now()).toBeGreaterThan(6 * 24 * 60 * 60 * 1000);
    expect(calls).toHaveLength(0);

    await client`UPDATE plus_location_grace SET startedAt = ${new Date(Date.now() - 8 * 24 * 60 * 60 * 1000).toISOString()} WHERE tenantId = ${tenant}`;
    const expired = await reconcilePlusLocationAccess(client, ptero, tenant);
    expect(expired.expired).toBe(true);
    expect(calls).toEqual([{ id: server.pteroServerId, suspended: true }]);
    const [flagged] = await client`SELECT plusLocationSuspended FROM servers WHERE id = ${server.id}`;
    expect(Number(flagged.plusLocationSuspended)).toBe(1);

    await setPlan(client, tenant);
    const restored = await reconcilePlusLocationAccess(client, ptero, tenant);
    expect(restored.active).toBe(false);
    expect(calls.at(-1)).toEqual({ id: server.pteroServerId, suspended: false });
    expect(await client`SELECT * FROM plus_location_grace WHERE tenantId = ${tenant}`).toHaveLength(0);
  });

  test('moving out of a locked location restores a grace-suspended server', async () => {
    const { client, tenant, server } = await setup();
    await client`INSERT INTO location_access ${client([{ locationId: 1, plusOnly: true }])}`;
    const calls: Array<{ id: number; suspended: boolean }> = [];
    const ptero = {
      setServerSuspended: async (id: number, suspended: boolean) => {
        calls.push({ id, suspended });
      },
    } as unknown as PteroClient;
    await startPlusLocationGrace(client, tenant, new Date(Date.now() - 8 * 24 * 60 * 60 * 1000));
    await reconcilePlusLocationAccess(client, ptero, tenant);
    expect(calls).toEqual([{ id: server.pteroServerId, suspended: true }]);

    await client`UPDATE servers SET locationId = 2 WHERE id = ${server.id}`;
    const moved = await reconcilePlusLocationAccess(client, ptero, tenant);
    expect(moved.active).toBe(false);
    expect(calls.at(-1)).toEqual({ id: server.pteroServerId, suspended: false });
  });

  test('does not start grace while the team still has Plus', async () => {
    const { client, tenant } = await setup();
    await client`INSERT INTO location_access ${client([{ locationId: 1, plusOnly: true }])}`;
    await setPlan(client, tenant);
    const state = await getPlusLocationGrace(client, tenant);
    expect(state.active).toBe(false);
    expect(await startPlusLocationGrace(client, tenant)).toBe(false);
  });
});

test('staff-issued manual plans ignore stale cancellation events', async () => {
  const { client, tenant } = await setup();
  const expiry = new Date(Date.now() + 86400000).toISOString();
  await client`INSERT INTO team_subscriptions (tenantId, status, paidUntil, manualOverride) VALUES (${tenant}, 'active', ${expiry}, TRUE) ON CONFLICT(tenantId) DO UPDATE SET status = 'active', paidUntil = ${expiry}, manualOverride = TRUE`;
  const end = Math.floor(Date.now() / 1000) + 86400;
  const stripe = {
    subscriptions: {
      retrieve: async () => ({
        id: 'sub_old',
        metadata: { application: 'altare-console', plan: 'plus', tenantId: tenant },
        customer: 'cus_team',
        status: 'canceled',
        cancel_at_period_end: false,
        latest_invoice: { status: 'paid', amount_paid: 799 },
        items: {
          data: [
            {
              quantity: 1,
              current_period_end: end,
              price: { lookup_key: 'altare_plus_team_usd_monthly_v1', currency: 'usd', unit_amount: 799 },
            },
          ],
        },
      }),
    },
  } as unknown as Stripe;
  await syncSubscription(client, stripe, 'sub_old');
  expect((await getTeamPlan(client, tenant)).plus).toBe(true);
  const [row] = await client`SELECT manualOverride, subscriptionId FROM team_subscriptions WHERE tenantId = ${tenant}`;
  expect(Number(row.manualOverride)).toBe(1);
  expect(row.subscriptionId).toBeNull();
});
