import { zodErrorResponse } from '../../../lib/schemas';
/**
 * Purchase history and confirmation routes
 */
import { Hono } from 'hono';
import type { AppEnv } from '../../../lib/hono-env';
import { requireMember } from '../../../lib/billing/auth';
import { confirmCheckoutSchema, confirmIntentSchema } from '../../../lib/billing/schemas';
import { applyCreditsToTenant } from '../../../lib/billing/transactions';
import { assertPaidAmount } from '../../../lib/billing/validation';
import { WalletError } from '../../../lib/wallet/service';
import type { PurchaseRow } from '../../../lib/billing/types';
import Stripe from 'stripe';

const router = new Hono<AppEnv>();

interface TenantCreditsRow {
  creditsCents: number;
}

// List purchase history
router.get('/:tenantId/billing/purchases', async (c) => {
  const { client } = c.get('db');
  const tenantId = c.req.param('tenantId');
  const r = await requireMember(c, tenantId);
  if (!r) return c.json({ error: 'Forbidden' }, 403);

  const rows = await client`
    SELECT id, stripeSessionId, amountUsdCents, creditsCents, status, createdAt, completedAt
    FROM billing_purchases
    WHERE tenantId = ${tenantId}
    ORDER BY createdAt DESC
  `;
  return c.json({ items: rows });
});

// Confirm checkout session payment
router.post('/:tenantId/billing/confirm', async (c) => {
  const cfg = c.get('config');
  const { client } = c.get('db');
  const tenantId = c.req.param('tenantId');
  const r = await requireMember(c, tenantId);
  if (!r) return c.json({ error: 'Forbidden' }, 403);
  if (!cfg.billing?.stripe?.secretKey) return c.json({ error: 'Billing not configured' }, 400);

  const parsed = confirmCheckoutSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json(zodErrorResponse(parsed.error), 400);
  const { sessionId } = parsed.data;

  const stripe = new Stripe(cfg.billing.stripe.secretKey);

  // Lookup our purchase
  const [purchase] =
    (await client`SELECT * FROM billing_purchases WHERE tenantId = ${tenantId} AND stripeSessionId = ${sessionId} LIMIT 1`) as [
      PurchaseRow?,
    ];
  if (!purchase) return c.json({ error: 'Purchase not found' }, 404);
  if (String(purchase.status) === 'paid') {
    const [after] = (await client`SELECT creditsCents FROM tenants WHERE id = ${tenantId} LIMIT 1`) as [
      TenantCreditsRow?,
    ];
    return c.json({ ok: true, balanceCents: Number(after?.creditsCents) || 0 });
  }

  try {
    const session = await stripe.checkout.sessions.retrieve(sessionId);
    const paid = session.payment_status === 'paid';
    if (!paid) return c.json({ error: 'Payment not completed' }, 400);

    assertPaidAmount(purchase, session.amount_total, session.currency, cfg.billing?.currency || 'usd');

    // Apply credits and finalize
    const balanceCents = await applyCreditsToTenant(c, tenantId, purchase.id);

    return c.json({ ok: true, balanceCents });
  } catch (e) {
    if (e instanceof WalletError) throw e;
    return c.json({ error: (e as Error)?.message || 'Failed to confirm payment' }, 500);
  }
});

// Confirm payment intent
router.post('/:tenantId/billing/confirm-intent', async (c) => {
  const cfg = c.get('config');
  const { client } = c.get('db');
  const tenantId = c.req.param('tenantId');
  const r = await requireMember(c, tenantId);
  if (!r) return c.json({ error: 'Forbidden' }, 403);
  if (!cfg.billing?.stripe?.secretKey) return c.json({ error: 'Billing not configured' }, 400);
  const parsed = confirmIntentSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json(zodErrorResponse(parsed.error), 400);
  const { purchaseId, paymentIntentId } = parsed.data;
  const stripe = new Stripe(cfg.billing.stripe.secretKey);
  try {
    const [purchase] =
      (await client`SELECT * FROM billing_purchases WHERE tenantId = ${tenantId} AND ${paymentIntentId ? client`stripePaymentIntentId = ${paymentIntentId}` : client`id = ${purchaseId}`} LIMIT 1`) as [
        PurchaseRow?,
      ];
    if (!purchase) return c.json({ error: 'Purchase not found' }, 404);
    if (String(purchase.status) === 'paid') {
      const [after] = (await client`SELECT creditsCents FROM tenants WHERE id = ${tenantId} LIMIT 1`) as [
        TenantCreditsRow?,
      ];
      return c.json({ ok: true, balanceCents: Number(after?.creditsCents) || 0 });
    }
    const piId = paymentIntentId || purchase.stripePaymentIntentId;
    if (!piId) return c.json({ error: 'Invalid purchase' }, 400);
    const pi = await stripe.paymentIntents.retrieve(piId);
    if (pi.status !== 'succeeded') return c.json({ error: 'Payment not completed' }, 400);
    assertPaidAmount(purchase, pi.amount_received, pi.currency, cfg.billing?.currency || 'usd');
    const balanceCents = await applyCreditsToTenant(c, tenantId, purchase.id);
    return c.json({ ok: true, balanceCents });
  } catch (e) {
    if (e instanceof WalletError) throw e;
    return c.json({ error: (e as Error)?.message || 'Failed to confirm payment' }, 500);
  }
});

// Cancel pending purchase
router.post('/:tenantId/billing/purchases/:id/cancel', async (c) => {
  const cfg = c.get('config');
  const { client } = c.get('db');
  const tenantId = c.req.param('tenantId');
  const id = c.req.param('id');
  const r = await requireMember(c, tenantId);
  if (!r) return c.json({ error: 'Forbidden' }, 403);
  if (!cfg.billing?.stripe?.secretKey) return c.json({ error: 'Billing not configured' }, 400);
  const stripe = new Stripe(cfg.billing.stripe.secretKey);
  const [purchase] =
    (await client`SELECT * FROM billing_purchases WHERE id = ${id} AND tenantId = ${tenantId} LIMIT 1`) as [
      PurchaseRow?,
    ];
  if (!purchase) return c.json({ error: 'Not found' }, 404);
  if (String(purchase.status) !== 'pending') return c.json({ error: 'Cannot cancel' }, 400);
  try {
    if (purchase.stripeSessionId) {
      try {
        await stripe.checkout.sessions.expire(purchase.stripeSessionId);
      } catch {}
    }
    if (purchase.stripePaymentIntentId) {
      try {
        await stripe.paymentIntents.cancel(purchase.stripePaymentIntentId);
      } catch {}
    }
  } catch {}
  await client`UPDATE billing_purchases SET status = 'failed' WHERE id = ${id}`;
  return c.json({ ok: true });
});

export default router;
