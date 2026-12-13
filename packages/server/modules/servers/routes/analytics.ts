import { Hono } from 'hono';
import type { AppEnv } from '../../../lib/hono-env';
import { getTenantServer } from '../../../lib/servers/queries';
import { aggregateBuckets, clipPeriods } from '../../../lib/analytics/store';
import {
  DAY,
  MINUTE,
  type AnalyticsResponse,
  type Cursor,
  type MetricBucket,
  type StatePeriod,
} from '../../../lib/analytics/types';
const router = new Hono<AppEnv>();
router.get('/:tenantId/servers/:id/analytics', async (c) => {
  const { client } = c.get('db');
  const server = await getTenantServer(client, c.req.param('tenantId'), c.req.param('id'));
  if (!server) return c.json({ error: 'Server not found' }, 404);
  const now = Date.now();
  const requestedTo = c.req.query('to') ? Number(c.req.query('to')) : now;
  const requestedFrom = c.req.query('from') ? Number(c.req.query('from')) : requestedTo - DAY;
  if (
    !Number.isFinite(requestedFrom) ||
    !Number.isFinite(requestedTo) ||
    requestedFrom < now - 180 * DAY - MINUTE ||
    requestedTo > now + MINUTE ||
    requestedFrom >= requestedTo ||
    requestedTo - requestedFrom > 180 * DAY
  )
    return c.json({ error: 'Choose a valid time range within the last 180 days.' }, 400);
  const resolution = requestedFrom >= now - 2 * DAY ? 1 : requestedFrom >= now - 30 * DAY ? 15 : 60;
  const unit = resolution * MINUTE;
  const from = Math.floor(requestedFrom / unit) * unit;
  const to = Math.min(now, requestedTo);
  const intervalMs = Math.max(unit, Math.ceil((to - from) / 600 / unit) * unit);
  const [rows, periods, cursors, first] = await Promise.all([
    client`SELECT * FROM server_metric_buckets WHERE serverId = ${server.id} AND resolution = ${resolution} AND at >= ${from} AND at < ${to} ORDER BY at` as Promise<
      MetricBucket[]
    >,
    client`SELECT * FROM server_state_periods WHERE serverId = ${server.id} AND fromAt < ${to} AND (toAt IS NULL OR toAt > ${from}) ORDER BY fromAt LIMIT 2001` as Promise<
      StatePeriod[]
    >,
    client`SELECT * FROM server_analytics_cursors WHERE serverId = ${server.id}` as Promise<Cursor[]>,
    client`SELECT MIN(fromAt) AS firstAt FROM server_state_periods WHERE serverId = ${server.id}` as Promise<
      { firstAt: number | null }[]
    >,
  ]);
  if (periods.length > 2000)
    return c.json(
      {
        error:
          'This range contains more than 2,000 availability changes. Choose a shorter time range to inspect its history.',
      },
      400,
    );
  const lastCollectedAt = cursors[0] ? Number(cursors[0].at) : null;
  const clipped = clipPeriods(periods, from, to, lastCollectedAt);
  let onlineMs = 0,
    offlineMs = 0,
    unknownMs = 0,
    otherMs = 0;
  for (const period of clipped) {
    const duration = Number(period.toAt) - period.fromAt;
    if (period.state === 'running') onlineMs += duration;
    else if (period.state === 'offline') offlineMs += duration;
    else if (period.state === 'unknown') unknownMs += duration;
    else otherMs += duration;
  }
  const knownMs = onlineMs + offlineMs + otherMs;
  const result: AnalyticsResponse = {
    from,
    to,
    resolutionMinutes: resolution,
    intervalMs,
    firstCollectedAt: first[0]?.firstAt != null ? Math.max(now - 180 * DAY, Number(first[0].firstAt)) : null,
    lastCollectedAt,
    points: aggregateBuckets(rows, from, to, intervalMs),
    periods: clipped,
    summary: {
      onlineMs,
      offlineMs,
      unknownMs,
      otherMs,
      uptimePercent: knownMs ? (onlineMs / knownMs) * 100 : null,
      coveragePercent: (knownMs / (to - from)) * 100,
    },
    limits: { memoryMb: server.memoryMb, diskMb: server.diskMb, cpuPercent: server.cpuPercent },
  };
  c.header('Cache-Control', 'private, no-store');
  return c.json(result);
});
export default router;
