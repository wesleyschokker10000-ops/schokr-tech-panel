/**
 * Wallet transaction utilities for billing
 */
import type { Context } from 'hono';
import type { AppEnv } from '../hono-env';
import { changeWalletBalance, WalletError } from '../wallet/service';
import { assertCents } from '@heliactyl/economy';

/**
 * Apply credits to tenant and update purchase status
 */
export async function applyCreditsToTenant(c: Context<AppEnv>, tenantId: string, purchaseId: string): Promise<number> {
  const { client } = c.get('db');

  return client.begin(async (handle) => {
    const tx = handle as typeof client;
    // Serialize different payments too: exactly one purchase receives the welcome bonus.
    await tx`UPDATE tenants SET updatedAt = updatedAt WHERE id = ${tenantId}`;
    const [purchase] =
      await tx`SELECT creditsCents, status FROM billing_purchases WHERE id = ${purchaseId} AND tenantId = ${tenantId}`;
    if (!purchase) throw new WalletError('Purchase not found', 404);
    const baseCreditsCents = Number(purchase.creditsCents);
    assertCents(baseCreditsCents, 1);
    const [{ count }] =
      await tx`SELECT COUNT(*) AS count FROM billing_purchases WHERE tenantId = ${tenantId} AND status = 'paid'`;
    const totalCreditsCents = baseCreditsCents + (Number(count) === 0 ? Math.round(baseCreditsCents * 0.15) : 0);
    const claim = await tx`UPDATE billing_purchases
      SET status = 'paid', creditsCents = ${totalCreditsCents}, completedAt = ${new Date().toISOString()}
      WHERE id = ${purchaseId} AND tenantId = ${tenantId} AND status <> 'paid'`;
    if (Number(claim.count) > 0) {
      return (
        await changeWalletBalance(tx, {
          tenantId,
          amountCents: totalCreditsCents,
          source: 'purchase',
          description: 'Credits purchase',
          operationId: `purchase:${purchaseId}`,
        })
      ).balanceCents;
    }
    const [after] = await tx`SELECT creditsCents FROM tenants WHERE id = ${tenantId}`;
    if (!after) throw new WalletError('Wallet not found', 404);
    return Number(after.creditsCents);
  });
}
