import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { createHeliaDB, type HeliaDB } from '../db';
import type { ServerConfig } from '../../types';
import {
  recordObservations,
  aggregateBuckets,
  networkDelta,
  pruneAnalytics,
  clipPeriods,
} from '../lib/analytics/store';
import { observationFromReading, createAnalyticsCollector } from '../lib/analytics/collector';
import {
  DAY,
  MINUTE,
  type Cursor,
  type Observation,
  type MetricBucket,
  type StatePeriod,
} from '../lib/analytics/types';
import type { PteroClient } from '../lib/ptero';
const originalFetch = globalThis.fetch;
let db: HeliaDB;
const base = Date.UTC(2026, 9, 22, 12);
const observation = (at: number, extra: Partial<Observation> = {}): Observation => ({
  serverId: 'server',
  nodeId: 1,
  at,
  state: 'running',
  cpu: 10,
  memory: 1024,
  disk: 2048,
  rxTotal: 1000,
  txTotal: 2000,
  uptime: at - base + 1000,
  ...extra,
});
beforeEach(async () => {
  db = await createHeliaDB({ database: { url: 'sqlite://:memory:' } } as ServerConfig);
  await db.migrate();
  await db.client`INSERT INTO users (id) VALUES ('user')`;
  await db.client`INSERT INTO tenants (id,name,ownerUserId,packageId) VALUES ('team','Test','user','test')`;
  await db.client`INSERT INTO servers (id,tenantId,pteroServerId,pteroIdentifier,name,eggId,dockerImage,memoryMb,diskMb,cpuPercent,locationId) VALUES ('server','team',1,'ident','Server',1,'test',2048,4096,100,1)`;
});
afterEach(async () => {
  globalThis.fetch = originalFetch;
  await db.client.close();
});
describe('historical analytics storage', () => {
  it('stores all retention tiers, preserves peaks, and does not duplicate a minute on retries', async () => {
    await recordObservations(db.client, db.adapter, [observation(base)]);
    await recordObservations(db.client, db.adapter, [observation(base, { cpu: 999 })]);
    await recordObservations(db.client, db.adapter, [
      observation(base + MINUTE, { cpu: 30, rxTotal: 2200, txTotal: 2600 }),
    ]);
    const rows = (await db.client`SELECT * FROM server_metric_buckets ORDER BY resolution,at`) as MetricBucket[];
    expect(rows).toHaveLength(4);
    const coarse = rows.find((row) => row.resolution === 15)!;
    expect(coarse.samples).toBe(2);
    expect(coarse.cpuSum).toBe(40);
    expect(coarse.cpuMax).toBe(30);
    expect(coarse.rxBytes).toBe(1200);
    expect(coarse.networkSeconds).toBe(60);
    const points = aggregateBuckets([coarse], base, base + 15 * MINUTE, 15 * MINUTE);
    expect(points[0].cpuAvg).toBe(20);
    expect(points[0].rxRate).toBe(20);
  });
  it('records offline periods and collector gaps separately, including after a restart', async () => {
    await recordObservations(db.client, db.adapter, [observation(base)]);
    await recordObservations(db.client, db.adapter, [
      observation(base + MINUTE, { state: 'offline', cpu: 0, memory: 0 }),
    ]);
    await recordObservations(db.client, db.adapter, [observation(base + 5 * MINUTE)]);
    const rows = (await db.client`SELECT * FROM server_state_periods ORDER BY fromAt`) as StatePeriod[];
    expect(rows.map((row) => row.state)).toEqual(['running', 'offline', 'unknown', 'running']);
    expect(rows[1].toAt).toBe(base + 2 * MINUTE);
    expect(rows[2].fromAt).toBe(base + 2 * MINUTE);
    expect(rows[2].toAt).toBe(base + 5 * MINUTE);
    const clipped = clipPeriods(rows, base - MINUTE, base + 8 * MINUTE, base + 5 * MINUTE);
    expect(clipped[0].state).toBe('unknown');
    expect(clipped.at(-1)?.state).toBe('unknown');
    expect(clipped.at(-1)?.fromAt).toBe(base + 6 * MINUTE);
  });
  it('leaves missing observations as null and does not interpolate across missing history', () => {
    const points = aggregateBuckets([], base, base + 5 * MINUTE, MINUTE);
    expect(points).toHaveLength(5);
    expect(points.every((point) => point.cpuAvg === null && point.rxRate === null && point.coverage === 0)).toBe(true);
  });
  it('never counts counter resets, node transfers, or missing intervals as transferred traffic', () => {
    const previous: Cursor = { ...observation(base), periodId: 'p' };
    expect(networkDelta(observation(base + MINUTE, { nodeId: 2, rxTotal: 9999 }), previous).seconds).toBe(0);
    expect(networkDelta(observation(base + MINUTE, { rxTotal: 10 }), previous).rx).toBe(0);
    expect(networkDelta(observation(base + 2 * MINUTE, { rxTotal: 9999 }), previous).seconds).toBe(0);
    expect(networkDelta(observation(base + MINUTE, { uptime: 1, rxTotal: 9999 }), previous).seconds).toBe(0);
  });
  it('retains hourly history after finer tiers expire and removes history when a server is deleted', async () => {
    await recordObservations(db.client, db.adapter, [observation(base)]);
    await pruneAnalytics(db.client, base + 3 * DAY);
    expect(
      (await db.client`SELECT resolution FROM server_metric_buckets ORDER BY resolution`).map(
        (row: { resolution: number }) => row.resolution,
      ),
    ).toEqual([15, 60]);
    await pruneAnalytics(db.client, base + 31 * DAY);
    expect(
      (await db.client`SELECT resolution FROM server_metric_buckets`).map(
        (row: { resolution: number }) => row.resolution,
      ),
    ).toEqual([60]);
    await db.client`DELETE FROM servers WHERE id='server'`;
    expect(await db.client`SELECT * FROM server_metric_buckets`).toHaveLength(0);
    expect(await db.client`SELECT * FROM server_state_periods`).toHaveLength(0);
    expect(await db.client`SELECT * FROM server_analytics_cursors`).toHaveLength(0);
  });
  it('treats a missing node as unknown rather than offline and respects lifecycle states', () => {
    expect(observationFromReading('server', 1, base).state).toBe('unknown');
    expect(observationFromReading('server', 1, base).cpu).toBeNull();
    expect(
      observationFromReading('server', 1, base, {
        state: 'offline',
        utilization: { cpu_absolute: 0, memory_bytes: 0, disk_bytes: 30 },
      }),
    ).toMatchObject({ state: 'offline', cpu: 0, disk: 30 });
    expect(observationFromReading('server', 1, base, { state: 'offline' }, 'installing').state).toBe('installing');
  });
});

describe('independent node collection', () => {
  it('collects a node once for multiple servers, ignores foreign servers, and stores no configuration secrets', async () => {
    await db.client`INSERT INTO servers (id,tenantId,pteroServerId,pteroIdentifier,name,eggId,dockerImage,memoryMb,diskMb,cpuPercent,locationId) VALUES ('two','team',2,'ident2','Second',1,'test',2048,4096,100,1)`;
    const ptero = {
      fetchAllServers: mock(async () => [
        { id: 1, uuid: 'uuid-one', node: 1, status: null },
        { id: 2, uuid: 'uuid-two', node: 1, status: null },
        { id: 3, uuid: 'foreign', node: 2 },
      ]),
      listNodes: mock(async () => [{ id: 1 }, { id: 2 }]),
      getNodeConnection: mock(async () => ({ baseUrl: 'https://node.invalid:8080', token: 'node-secret' })),
    };
    const fetcher = mock(async () =>
      Response.json([
        {
          state: 'running',
          configuration: { uuid: 'uuid-one', environment: { password: 'do-not-store' } },
          utilization: {
            cpu_absolute: 21,
            memory_bytes: 1024,
            disk_bytes: 2048,
            uptime: 1000,
            network: { rx_bytes: 10, tx_bytes: 20 },
          },
        },
        {
          state: 'offline',
          configuration: { uuid: 'uuid-two' },
          utilization: { cpu_absolute: 0, memory_bytes: 0, disk_bytes: 2048 },
        },
      ]),
    );
    globalThis.fetch = fetcher as unknown as typeof fetch;
    const collector = createAnalyticsCollector({
      client: db.client,
      adapter: db.adapter,
      ptero: ptero as unknown as PteroClient,
      enabled: true,
    });
    await collector.collect();
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(ptero.getNodeConnection).toHaveBeenCalledTimes(1);
    const cursors = await db.client`SELECT * FROM server_analytics_cursors ORDER BY serverId`;
    expect(cursors.map((row: { state: string }) => row.state)).toEqual(['running', 'offline']);
    expect(JSON.stringify(cursors)).not.toContain('do-not-store');
    await collector.stop();
  });
  it('records a node outage as unknown rather than server downtime', async () => {
    const ptero = {
      fetchAllServers: async () => [{ id: 1, uuid: 'uuid-one', node: 1, status: null }],
      listNodes: async () => [{ id: 1 }],
      getNodeConnection: async () => ({ baseUrl: 'https://node.invalid', token: 'secret' }),
    };
    globalThis.fetch = mock(async () => new Response('Unavailable', { status: 503 })) as unknown as typeof fetch;
    const collector = createAnalyticsCollector({
      client: db.client,
      adapter: db.adapter,
      ptero: ptero as unknown as PteroClient,
      enabled: true,
    });
    await collector.collect();
    expect((await db.client`SELECT state FROM server_analytics_cursors`)[0].state).toBe('unknown');
    expect((await db.client`SELECT known FROM server_metric_buckets`)[0].known).toBe(0);
    await collector.stop();
  });
});
