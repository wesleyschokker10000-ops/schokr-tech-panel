import { requireFeature } from '../../../lib/features';
import { zodErrorResponse } from '../../../lib/schemas';
/**
 * Checkout and payment processing routes
 */
import { Hono } from 'hono';
import type { AppEnv } from '../../../lib/hono-env';
import { requireMember } from '../../../lib/billing/auth';
import { checkoutSchema } from '../../../lib/billing/schemas';
import { getOrCreateStripeCustomer } from '../../../lib/billing/stripe';
import { getOriginFromRequest } from '../../../lib/billing/utils';
import { calculateCreditsCents } from '../../../lib/billing/calculations';
import { CREDIT_SALE, isCreditSaleActive } from '@heliactyl/types/halloween';
import type { CountRow } from '../../../lib/billing/types';
import { createRateLimiter } from '../../../lib/ratelimit';
import { extractIp } from '../../../lib/auth/session-helpers';
import { randomUUID } from 'node:crypto';
import Stripe from 'stripe';

const router = new Hono<AppEnv>();
router.use('*', async (c, next) => {
  if (c.req.method === 'POST') await requireFeature(c.get('db').client, 'creditPurchases');
  await next();
});

function getAntiAbuseConfig(cfg: AppEnv['Variables']['config']) {
  const abuse = cfg.billing?.antiAbuse || {};
  return {
    enabled: abuse.enabled !== false,
    minAmountUsdCents: Number(abuse.minAmountUsdCents ?? 500),
    maxAmountUsdCents: Number(abuse.maxAmountUsdCents ?? 200000),
    maxPendingPerTenant: Number(abuse.maxPendingPerTenant ?? 3),
    maxAttemptsPerHourPerTenant: Number(abuse.maxAttemptsPerHourPerTenant ?? 10),
    maxAttemptsPer10MinPerIp: Number(abuse.maxAttemptsPer10MinPerIp ?? 8),
  };
}

// Create checkout session for hosted payment page
router.post('/:tenantId/billing/checkout', async (c) => {
  const cfg = c.get('config');
  const redis = c.get('redis');
  const { client } = c.get('db');
  const tenantId = c.req.param('tenantId');
  const member = await requireMember(c, tenantId);
  if (!member) return c.json({ error: 'Forbidden' }, 403);

  const parsed = checkoutSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!cfg.billing?.stripe?.secretKey) return c.json({ error: 'Billing not configured' }, 400);

  const antiAbuse = getAntiAbuseConfig(cfg);
  if (!parsed.success) {
    return c.json(zodErrorResponse(parsed.error), 400);
  }
  const { amountUsdCents } = parsed.data;
  if (amountUsdCents < antiAbuse.minAmountUsdCents) {
    const minUsd = (antiAbuse.minAmountUsdCents / 100).toFixed(2);
    return c.json({ error: `Minimum purchase is $${minUsd}` }, 400);
  }
  if (amountUsdCents > antiAbuse.maxAmountUsdCents) {
    const maxUsd = (antiAbuse.maxAmountUsdCents / 100).toFixed(2);
    return c.json({ error: `Maximum purchase is $${maxUsd}` }, 400);
  }

  if (antiAbuse.enabled) {
    const staleCutoff = new Date(Date.now() - 30 * 60 * 1000).toISOString();
    await client`
      UPDATE billing_purchases
      SET status = 'failed'
      WHERE tenantId = ${tenantId} AND status = 'pending' AND createdAt < ${staleCutoff}
    `;

    const [pendingRow] = (await client`
      SELECT COUNT(*) as count
      FROM billing_purchases
      WHERE tenantId = ${tenantId} AND status = 'pending'
    `) as [CountRow?];
    const pendingCount = Number(pendingRow?.count || 0);
    if (pendingCount >= antiAbuse.maxPendingPerTenant) {
      return c.json({ error: 'Too many pending purchases. Complete or cancel existing checkout sessions first.' }, 429);
    }

    const hourlyWindow = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const [hourlyRow] = (await client`
      SELECT COUNT(*) as count
      FROM billing_purchases
      WHERE tenantId = ${tenantId} AND createdAt >= ${hourlyWindow}
    `) as [CountRow?];
    const hourlyAttempts = Number(hourlyRow?.count || 0);
    if (hourlyAttempts >= antiAbuse.maxAttemptsPerHourPerTenant) {
      return c.json({ error: 'Checkout temporarily rate limited for this team. Please try again later.' }, 429);
    }

    const ip = extractIp(c) || 'unknown';
    const ipLimiter = createRateLimiter(redis, 'billing:checkout:ip', {
      limit: antiAbuse.maxAttemptsPer10MinPerIp,
      windowSeconds: 600,
      disabled: cfg.security?.disableRateLimits,
    });
    const ipCheck = await ipLimiter(ip);
    if (!ipCheck.allowed) {
      return c.json({ error: 'Too many checkout attempts from this network. Please wait and try again.' }, 429);
    }
  }

  const creditsPerUsd = Number(cfg.billing.creditsPerUsd || 750);
  let creditsCents = calculateCreditsCents(amountUsdCents, creditsPerUsd);
  const saleActive = isCreditSaleActive();
  if (saleActive) creditsCents = Math.round(creditsCents * (1 + CREDIT_SALE.bonusPercent / 100));

  const stripe = new Stripe(cfg.billing.stripe.secretKey);
  const origin = getOriginFromRequest(c);
  const successUrl = `${origin}/billing/balance/buy?session_id={CHECKOUT_SESSION_ID}`;
  const cancelUrl = `${origin}/billing/balance/buy?cancelled=1`;

  try {
    const customerId = await getOrCreateStripeCustomer(c, stripe, tenantId);
    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      customer: customerId,
      allowed_payment_method_types: ['card'],
      line_items: [
        {
          price_data: {
            currency: cfg.billing.currency || 'usd',
            product_data: {
              name: 'Credits',
              description: saleActive
                ? `${creditsPerUsd} credits per $1.00 (+${CREDIT_SALE.bonusPercent}% Halloween bonus)`
                : `${creditsPerUsd} credits per $1.00`,
            },
            unit_amount: amountUsdCents,
          },
          quantity: 1,
        },
      ],
      success_url: successUrl,
      cancel_url: cancelUrl,
      metadata: {
        tenantId,
        userId: member.sess.userId,
        creditsCents: String(creditsCents),
      },
      payment_intent_data: {
        metadata: {
          tenantId,
          userId: member.sess.userId,
          creditsCents: String(creditsCents),
        },
      },
    });

    const id = randomUUID();
    await client`INSERT INTO billing_purchases ${client([{ createdAt: new Date().toISOString(), id, tenantId, stripeSessionId: session.id, amountUsdCents, currency: cfg.billing?.currency || 'usd', creditsCents, status: 'pending' }])}`;

    return c.json({ url: session.url, sessionId: session.id });
  } catch (e) {
    return c.json({ error: (e as Error)?.message || 'Failed to create checkout session' }, 500);
  }
});

// Legacy route intentionally disabled to force hosted Stripe Checkout only.
router.post('/:tenantId/billing/pay-with-card', async () => {
  return new Response(JSON.stringify({ error: 'Direct card payments are disabled. Use Stripe Checkout.' }), {
    status: 410,
    headers: { 'content-type': 'application/json' },
  });
});

export default router;
