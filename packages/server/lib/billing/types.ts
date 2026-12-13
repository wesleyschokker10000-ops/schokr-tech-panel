/**
 * Row shapes for billing queries (columns per schema.yml)
 */

/** Row of the `billing_purchases` table. */
export interface PurchaseRow {
  id: string;
  tenantId: string;
  stripeSessionId: string | null;
  stripePaymentIntentId: string | null;
  amountUsdCents: number;
  currency: string | null;
  creditsCents: number;
  status: string; // 'pending' | 'paid' | 'failed'
  createdAt: string;
  completedAt: string | null;
}

/** Result row of a `SELECT COUNT(*) as count` query. */
export interface CountRow {
  count: number;
}

/** Result of an UPDATE/INSERT statement (Bun.SQL exposes affected-row `count`). */
export interface WriteResult {
  count?: number;
}
