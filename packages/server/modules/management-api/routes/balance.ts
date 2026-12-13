/**
 * Balance and transaction history routes
 * Handles balance queries, transaction history, and individual transaction lookups
 */
import { Hono } from 'hono';
import type { Context } from 'hono';
import type { AppEnv } from '../../../lib/hono-env';
import { findTenant } from '../../../lib/management-api/helpers';

const router = new Hono<AppEnv>();

/** Row shape for the /history listing (schema.yml `wallet_transactions` columns). */
export interface WalletTransactionHistoryRow {
  id: string;
  amountCents: number;
  type: string;
  description: string | null;
  counterpartyHandle: string | null;
  createdAt: string;
}

/** Row shape for /transaction/:id (wallet_transactions joined to tenants). */
export interface WalletTransactionDetailRow extends WalletTransactionHistoryRow {
  tenantId: string;
  tenantName: string | null;
  walletAddress: string | null;
}

// GET /api/management/balance?identifier=<tenantId|handle>
router.get('/balance', async (c: Context<AppEnv>) => {
  const identifier = c.req.query('identifier');
  if (!identifier) return c.json({ error: 'Missing identifier parameter' }, 400);

  const { client } = c.get('db');
  const tenant = await findTenant(client, identifier);
  if (!tenant) return c.json({ error: 'Tenant not found' }, 404);

  return c.json({
    tenantId: tenant.id,
    tenantName: tenant.name,
    walletAddress: tenant.handle || null,
    balanceCents: Number(tenant.creditsCents),
    balanceCredits: Number(tenant.creditsCents) / 100,
  });
});

// GET /api/management/history?identifier=<tenantId|handle>&limit=50&offset=0
router.get('/history', async (c: Context<AppEnv>) => {
  const identifier = c.req.query('identifier');
  if (!identifier) return c.json({ error: 'Missing identifier parameter' }, 400);

  const rawLimit = parseInt(c.req.query('limit') || '50');
  const rawOffset = parseInt(c.req.query('offset') || '0');
  const limit = Math.min(100, Math.max(1, Number.isFinite(rawLimit) ? rawLimit : 50));
  const offset = Math.max(0, Number.isFinite(rawOffset) ? rawOffset : 0);

  const { client } = c.get('db');
  const tenant = await findTenant(client, identifier);
  if (!tenant) return c.json({ error: 'Tenant not found' }, 404);

  const transactions = (await client`
    SELECT
      id,
      amountCents,
      type,
      description,
      counterpartyHandle,
      createdAt
    FROM wallet_transactions
    WHERE tenantId = ${tenant.id}
    ORDER BY createdAt DESC
    LIMIT ${limit}
    OFFSET ${offset}
  `) as WalletTransactionHistoryRow[];

  return c.json({
    tenantId: tenant.id,
    transactions: transactions.map((t) => ({
      id: t.id,
      amountCents: Number(t.amountCents),
      amountCredits: Number(t.amountCents) / 100,
      type: t.type,
      description: t.description,
      counterparty: t.counterpartyHandle || null,
      createdAt: t.createdAt,
    })),
    limit,
    offset,
    total: transactions.length,
  });
});

// GET /api/management/transaction/:id
router.get('/transaction/:id', async (c: Context<AppEnv>) => {
  const txId = c.req.param('id');
  if (!txId) return c.json({ error: 'Missing transaction ID' }, 400);

  const { client } = c.get('db');
  const [tx] = (await client`
    SELECT
      wt.id,
      wt.tenantId,
      wt.amountCents,
      wt.type,
      wt.description,
      wt.counterpartyHandle,
      wt.createdAt,
      t.name as tenantName,
      t.handle as walletAddress
    FROM wallet_transactions wt
    LEFT JOIN tenants t ON t.id = wt.tenantId
    WHERE wt.id = ${txId}
    LIMIT 1
  `) as [WalletTransactionDetailRow?];

  if (!tx) return c.json({ error: 'Transaction not found' }, 404);

  return c.json({
    id: tx.id,
    tenantId: tx.tenantId,
    tenantName: tx.tenantName,
    walletAddress: tx.walletAddress,
    amountCents: Number(tx.amountCents),
    amountCredits: Number(tx.amountCents) / 100,
    type: tx.type,
    description: tx.description,
    counterparty: tx.counterpartyHandle || null,
    createdAt: tx.createdAt,
  });
});

export default router;
