import { randomUUID } from 'node:crypto';
import type { HeliaDBClient, HeliaDB } from '../../db';
import {
  DAY,
  MINUTE,
  RETENTION,
  type Cursor,
  type MetricBucket,
  type Observation,
  type AnalyticsPoint,
  type StatePeriod,
} from './types';
import { nativeAggregateBuckets } from './native';

const finite = (value: number | null) => (value != null && Number.isFinite(value) && value >= 0 ? value : 0);
export function networkDelta(current: Observation, previous?: Cursor) {
  const seconds = previous ? (current.at - Number(previous.at)) / 1000 : 0;
  const valid =
    previous &&
    seconds > 0 &&
    seconds <= 90 &&
    current.nodeId === previous.nodeId &&
    current.state === 'running' &&
    previous.state === 'running' &&
    current.uptime != null &&
    previous.uptime != null &&
    current.uptime >= previous.uptime &&
    current.rxTotal != null &&
    previous.rxTotal != null &&
    current.txTotal != null &&
    previous.txTotal != null &&
    current.rxTotal >= previous.rxTotal &&
    current.txTotal >= previous.txTotal;
  return valid
    ? { rx: finite(current.rxTotal! - previous.rxTotal!), tx: finite(current.txTotal! - previous.txTotal!), seconds }
    : { rx: 0, tx: 0, seconds: 0 };
}

export function makeBucket(observation: Observation, resolution: number, previous?: Cursor): MetricBucket {
  const at = Math.floor(observation.at / (resolution * MINUTE)) * resolution * MINUTE;
  const delta = networkDelta(observation, previous);
  const known = [observation.cpu, observation.memory, observation.disk].every(
    (value) => value != null && Number.isFinite(value) && value >= 0,
  );
  return {
    id: `${observation.serverId}:${resolution}:${at}`,
    serverId: observation.serverId,
    resolution,
    at,
    samples: 1,
    known: known ? 1 : 0,
    online: observation.state === 'running' ? 1 : 0,
    cpuSum: known ? finite(observation.cpu) : 0,
    cpuMax: known ? finite(observation.cpu) : 0,
    memorySum: known ? finite(observation.memory) : 0,
    memoryMax: known ? finite(observation.memory) : 0,
    diskSum: known ? finite(observation.disk) : 0,
    diskMax: known ? finite(observation.disk) : 0,
    rxBytes: delta.rx,
    txBytes: delta.tx,
    networkSeconds: delta.seconds,
    rxPeak: delta.seconds ? delta.rx / delta.seconds : 0,
    txPeak: delta.seconds ? delta.tx / delta.seconds : 0,
  };
}

/** Three tiers are written together, so retention never depends on a later compaction job. */
export async function recordObservations(
  client: HeliaDBClient,
  adapter: HeliaDB['adapter'],
  observations: Observation[],
) {
  if (!observations.length) return;
  const cursors = (await client`SELECT * FROM server_analytics_cursors`) as Cursor[];
  const byId = new Map(cursors.map((row) => [row.serverId, row]));
  for (let offset = 0; offset < observations.length; offset += 40) {
    const batch = observations.slice(offset, offset + 40);
    await client.begin(async (tx) => {
      const liveRows = (await tx`SELECT id FROM servers WHERE id IN ${tx(batch.map((item) => item.serverId))}`) as {
        id: string;
      }[];
      const liveIds = new Set(liveRows.map((row) => row.id));
      const buckets: MetricBucket[] = [];
      const nextCursors: Cursor[] = [];
      for (const item of batch) {
        if (!liveIds.has(item.serverId)) continue;
        const previous = byId.get(item.serverId);
        if (previous && Math.floor(Number(previous.at) / MINUTE) >= Math.floor(item.at / MINUTE)) continue;
        let periodId = previous?.periodId;
        const gap = previous && item.at - Number(previous.at) > 90_000;
        if (gap) {
          const lostAt = Number(previous.at) + MINUTE;
          await tx`UPDATE server_state_periods SET toAt = ${lostAt} WHERE id = ${periodId!}`;
          await tx`INSERT INTO server_state_periods ${tx({ id: randomUUID(), serverId: item.serverId, fromAt: lostAt, toAt: item.at, state: 'unknown' })}`;
        }
        if (!previous || gap || previous.state !== item.state) {
          if (previous && !gap) await tx`UPDATE server_state_periods SET toAt = ${item.at} WHERE id = ${periodId!}`;
          periodId = randomUUID();
          await tx`INSERT INTO server_state_periods ${tx({ id: periodId, serverId: item.serverId, fromAt: item.at, toAt: null, state: item.state })}`;
        }
        nextCursors.push({ ...item, periodId: periodId! });
        for (const tier of RETENTION) buckets.push(makeBucket(item, tier.resolution, previous));
      }
      if (!buckets.length) return;
      if (adapter === 'mysql') {
        await tx`INSERT INTO server_metric_buckets ${tx(buckets)} ON DUPLICATE KEY UPDATE
          samples = samples + VALUES(samples), known = known + VALUES(known), online = online + VALUES(online),
          cpuSum = cpuSum + VALUES(cpuSum), cpuMax = GREATEST(cpuMax, VALUES(cpuMax)), memorySum = memorySum + VALUES(memorySum), memoryMax = GREATEST(memoryMax, VALUES(memoryMax)),
          diskSum = diskSum + VALUES(diskSum), diskMax = GREATEST(diskMax, VALUES(diskMax)), rxBytes = rxBytes + VALUES(rxBytes), txBytes = txBytes + VALUES(txBytes), networkSeconds = networkSeconds + VALUES(networkSeconds),
          rxPeak = GREATEST(rxPeak, VALUES(rxPeak)), txPeak = GREATEST(txPeak, VALUES(txPeak))`;
      } else {
        await tx`INSERT INTO server_metric_buckets ${tx(buckets)} ON CONFLICT (id) DO UPDATE SET
          samples = server_metric_buckets.samples + excluded.samples, known = server_metric_buckets.known + excluded.known, online = server_metric_buckets.online + excluded.online,
          cpuSum = server_metric_buckets.cpuSum + excluded.cpuSum, cpuMax = CASE WHEN server_metric_buckets.cpuMax > excluded.cpuMax THEN server_metric_buckets.cpuMax ELSE excluded.cpuMax END,
          memorySum = server_metric_buckets.memorySum + excluded.memorySum, memoryMax = CASE WHEN server_metric_buckets.memoryMax > excluded.memoryMax THEN server_metric_buckets.memoryMax ELSE excluded.memoryMax END,
          diskSum = server_metric_buckets.diskSum + excluded.diskSum, diskMax = CASE WHEN server_metric_buckets.diskMax > excluded.diskMax THEN server_metric_buckets.diskMax ELSE excluded.diskMax END,
          rxBytes = server_metric_buckets.rxBytes + excluded.rxBytes, txBytes = server_metric_buckets.txBytes + excluded.txBytes, networkSeconds = server_metric_buckets.networkSeconds + excluded.networkSeconds,
          rxPeak = CASE WHEN server_metric_buckets.rxPeak > excluded.rxPeak THEN server_metric_buckets.rxPeak ELSE excluded.rxPeak END,
          txPeak = CASE WHEN server_metric_buckets.txPeak > excluded.txPeak THEN server_metric_buckets.txPeak ELSE excluded.txPeak END`;
      }
      // Only one collector owns these cursors; replace in this transaction without dialect-specific upserts.
      await tx`DELETE FROM server_analytics_cursors WHERE serverId IN ${tx(nextCursors.map((cursor) => cursor.serverId))}`;
      await tx`INSERT INTO server_analytics_cursors ${tx(nextCursors)}`;
    });
  }
}

export async function pruneAnalytics(client: HeliaDBClient, now = Date.now()) {
  for (const tier of RETENTION) {
    const cutoff = Math.floor((now - tier.days * DAY) / (tier.resolution * MINUTE)) * tier.resolution * MINUTE;
    await client`DELETE FROM server_metric_buckets WHERE resolution = ${tier.resolution} AND at < ${cutoff}`;
  }
  await client`DELETE FROM server_state_periods WHERE toAt IS NOT NULL AND toAt < ${now - 180 * DAY}`;
}

export function aggregateBucketsJs(
  rows: MetricBucket[],
  from: number,
  to: number,
  intervalMs: number,
): AnalyticsPoint[] {
  const buckets = new Map<number, MetricBucket>();
  for (const row of rows) {
    const at = from + Math.floor((Number(row.at) - from) / intervalMs) * intervalMs;
    const existing = buckets.get(at);
    if (!existing) buckets.set(at, { ...row, at });
    else {
      for (const key of [
        'samples',
        'known',
        'online',
        'cpuSum',
        'memorySum',
        'diskSum',
        'rxBytes',
        'txBytes',
        'networkSeconds',
      ] as const)
        existing[key] = Number(existing[key]) + Number(row[key]);
      for (const key of ['cpuMax', 'memoryMax', 'diskMax', 'rxPeak', 'txPeak'] as const)
        existing[key] = Math.max(Number(existing[key]), Number(row[key]));
    }
  }
  const points: AnalyticsPoint[] = [];
  for (let at = from; at < to; at += intervalMs) {
    const row = buckets.get(at);
    const known = Number(row?.known ?? 0);
    const seconds = Number(row?.networkSeconds ?? 0);
    points.push({
      at,
      samples: Number(row?.samples ?? 0),
      known,
      coverage: row ? Math.min(1, known / Math.max(1, Math.min(intervalMs, to - at) / MINUTE)) : 0,
      online: Number(row?.online ?? 0),
      cpuAvg: known ? Number(row!.cpuSum) / known : null,
      cpuMax: known ? Number(row!.cpuMax) : null,
      memoryAvg: known ? Number(row!.memorySum) / known : null,
      memoryMax: known ? Number(row!.memoryMax) : null,
      diskAvg: known ? Number(row!.diskSum) / known : null,
      diskMax: known ? Number(row!.diskMax) : null,
      rxRate: seconds ? Number(row!.rxBytes) / seconds : null,
      txRate: seconds ? Number(row!.txBytes) / seconds : null,
      networkSeconds: seconds,
      rxBytes: Number(row?.rxBytes ?? 0),
      txBytes: Number(row?.txBytes ?? 0),
      rxPeak: seconds ? Number(row!.rxPeak) : null,
      txPeak: seconds ? Number(row!.txPeak) : null,
    });
  }
  return points;
}

/**
 * Aggregates metric buckets into analytics points. Uses the native Rust
 * implementation when available; otherwise falls back to the pure TypeScript
 * implementation. The two are pinned to identical semantics by tests.
 */
export function aggregateBuckets(rows: MetricBucket[], from: number, to: number, intervalMs: number): AnalyticsPoint[] {
  const native = nativeAggregateBuckets(rows, from, to, intervalMs);
  if (native) return native;
  return aggregateBucketsJs(rows, from, to, intervalMs);
}

export function clipPeriods(
  rows: StatePeriod[],
  from: number,
  to: number,
  lastCollectedAt: number | null,
): StatePeriod[] {
  const result: StatePeriod[] = [];
  const append = (period: StatePeriod) => {
    const previous = result.at(-1);
    if (previous && previous.state === period.state && previous.toAt === period.fromAt) previous.toAt = period.toAt;
    else result.push(period);
  };
  let at = from;
  for (const row of rows) {
    const start = Math.max(from, Number(row.fromAt));
    const end = Math.min(to, row.toAt == null ? Math.min(to, (lastCollectedAt ?? start) + MINUTE) : Number(row.toAt));
    if (start >= to || end <= from || end <= start) continue;
    if (start > at) append({ id: `gap:${at}`, serverId: row.serverId, fromAt: at, toAt: start, state: 'unknown' });
    append({ ...row, fromAt: start, toAt: end });
    at = Math.max(at, end);
  }
  if (at < to) append({ id: `gap:${at}`, serverId: rows[0]?.serverId ?? '', fromAt: at, toAt: to, state: 'unknown' });
  return result;
}
