/**
 * Analytics and reporting routes
 * Handles leaderboard and platform statistics
 */
import { Hono } from 'hono';
import type { Context } from 'hono';
import type { AppEnv } from '../../../lib/hono-env';

const router = new Hono<AppEnv>();

/** Row shape for the /leaderboard listing (schema.yml `tenants` columns). */
export interface LeaderboardTenantRow {
  id: string;
  name: string;
  handle: string | null;
  creditsCents: number;
  ownerUserId: string;
  createdAt: string;
}

/** Aggregate row for the tenants half of /stats (SUM/AVG/etc. are null on empty tables). */
interface TenantTotalsRow {
  totalTenants: number;
  totalCreditsCents: number | null;
  avgCreditsCents: number | null;
  maxCreditsCents: number | null;
  minCreditsCents: number | null;
}

/** Aggregate row for the transactions half of /stats. */
interface TransactionTotalsRow {
  totalTransactions: number;
  totalAdded: number | null;
  totalRemoved: number | null;
}

// GET /api/management/leaderboard?limit=100
router.get('/leaderboard', async (c: Context<AppEnv>) => {
  const rawLimit = parseInt(c.req.query('limit') || '100');
  const limit = Math.min(1000, Math.max(1, Number.isFinite(rawLimit) ? rawLimit : 100));

  const { client } = c.get('db');
  const tenants = (await client`
    SELECT
      id,
      name,
      handle,
      creditsCents,
      ownerUserId,
      createdAt
    FROM tenants
    ORDER BY creditsCents DESC
    LIMIT ${limit}
  `) as LeaderboardTenantRow[];

  return c.json({
    leaderboard: tenants.map((t, i) => ({
      rank: i + 1,
      tenantId: t.id,
      tenantName: t.name,
      walletAddress: t.handle || null,
      balanceCents: Number(t.creditsCents),
      balanceCredits: Number(t.creditsCents) / 100,
    })),
    total: tenants.length,
  });
});

// GET /api/management/stats
router.get('/stats', async (c: Context<AppEnv>) => {
  const { client } = c.get('db');

  const [totalStats] = (await client`
    SELECT
      COUNT(*) as totalTenants,
      SUM(creditsCents) as totalCreditsCents,
      AVG(creditsCents) as avgCreditsCents,
      MAX(creditsCents) as maxCreditsCents,
      MIN(creditsCents) as minCreditsCents
    FROM tenants
  `) as [TenantTotalsRow?];

  const [txStats] = (await client`
    SELECT
      COUNT(*) as totalTransactions,
      SUM(CASE WHEN amountCents > 0 THEN amountCents ELSE 0 END) as totalAdded,
      SUM(CASE WHEN amountCents < 0 THEN ABS(amountCents) ELSE 0 END) as totalRemoved
    FROM wallet_transactions
  `) as [TransactionTotalsRow?];

  return c.json({
    tenants: {
      total: Number(totalStats?.totalTenants || 0),
      totalCreditsCents: Number(totalStats?.totalCreditsCents || 0),
      totalCredits: Number(totalStats?.totalCreditsCents || 0) / 100,
      avgCreditsCents: Math.round(Number(totalStats?.avgCreditsCents || 0)),
      avgCredits: Math.round(Number(totalStats?.avgCreditsCents || 0)) / 100,
      maxCreditsCents: Number(totalStats?.maxCreditsCents || 0),
      minCreditsCents: Number(totalStats?.minCreditsCents || 0),
    },
    transactions: {
      total: Number(txStats?.totalTransactions || 0),
      totalAddedCents: Number(txStats?.totalAdded || 0),
      totalRemovedCents: Number(txStats?.totalRemoved || 0),
      totalAdded: Number(txStats?.totalAdded || 0) / 100,
      totalRemoved: Number(txStats?.totalRemoved || 0) / 100,
    },
  });
});

export default router;
