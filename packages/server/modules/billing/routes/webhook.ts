import { syncSubscription } from '../../../lib/billing/subscriptions';
import { Hono } from 'hono';
import type { Context } from 'hono';
import Stripe from 'stripe';
import type { AppEnv } from '../../../lib/hono-env';
import type { PurchaseRow } from '../../../lib/billing/types';
import { assertPaidAmount } from '../../../lib/billing/validation';
import { applyCreditsToTenant } from '../../../lib/billing/transactions';
import { broadcastCreditsUpdated } from '../../../lib/tenants/sse';
import { reconcilePlusLocationAccess } from '../../../lib/plus-location';

const router = new Hono<AppEnv>();

/** Apply subscription state, then keep Plus-location grace and suspensions in sync. */
async function applySubscription(c: Context<AppEnv>, subscriptionId: string) {
  const key = c.get('config').billing?.stripe?.secretKey;
  if (!key) return;
  const { client } = c.get('db');
  const matched = await syncSubscription(client, new Stripe(key), subscriptionId);
  if (!matched) return;
  const [row] = await client`SELECT tenantId FROM team_subscriptions WHERE subscriptionId = ${subscriptionId}`;
  if (row?.tenantId) await reconcilePlusLocationAccess(client, c.get('ptero'), String(row.tenantId), c.get('audit'));
}

/** Stripe retries safely: paid state, wallet credit, bonus, and ledger commit together. */
router.post('/webhook', async (c) => {
  const cfg = c.get('config');
  const settings = cfg.billing?.stripe;
  if (!settings?.secretKey || !settings.webhookSecret)
    return c.json({ error: 'Payment webhook is not configured' }, 503);
  const signature = c.req.header('stripe-signature');
  if (!signature) return c.json({ error: 'Missing payment signature' }, 400);
  let event: Stripe.Event;
  try {
    event = await new Stripe(settings.secretKey).webhooks.constructEventAsync(
      await c.req.text(),
      signature,
      settings.webhookSecret,
    );
  } catch {
    return c.json({ error: 'Invalid payment signature' }, 400);
  }
  if (event.type.startsWith('customer.subscription.')) {
    await applySubscription(c, (event.data.object as Stripe.Subscription).id);
    return c.json({ received: true });
  }
  if (event.type === 'invoice.paid' || event.type === 'invoice.payment_failed') {
    const invoice = event.data.object;
    const subscription = invoice.parent?.subscription_details?.subscription;
    if (subscription) await applySubscription(c, typeof subscription === 'string' ? subscription : subscription.id);
    return c.json({ received: true });
  }
  if (event.type === 'checkout.session.completed' && event.data.object.mode === 'subscription') {
    const subscription = event.data.object.subscription;
    if (subscription) await applySubscription(c, typeof subscription === 'string' ? subscription : subscription.id);
    return c.json({ received: true });
  }
  let providerId: string;
  let provider: 'session' | 'intent';
  let amount: number | null;
  let currency: string | null;
  if (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') {
    const session = event.data.object;
    if (session.payment_status !== 'paid') return c.json({ received: true });
    providerId = session.id;
    provider = 'session';
    amount = session.amount_total;
    currency = session.currency;
  } else if (event.type === 'payment_intent.succeeded') {
    const intent = event.data.object;
    if (intent.status !== 'succeeded') return c.json({ received: true });
    providerId = intent.id;
    provider = 'intent';
    amount = intent.amount_received;
    currency = intent.currency;
  } else return c.json({ received: true });

  const { client } = c.get('db');
  const [purchase] =
    provider === 'session'
      ? await client<PurchaseRow[]>`SELECT * FROM billing_purchases WHERE stripeSessionId = ${providerId}`
      : await client<PurchaseRow[]>`SELECT * FROM billing_purchases WHERE stripePaymentIntentId = ${providerId}`;
  // This Stripe account may also receive payments for other products.
  if (!purchase) return c.json({ received: true });
  assertPaidAmount(purchase, amount, currency, cfg.billing?.currency || 'usd');
  const balanceCents = await applyCreditsToTenant(c, purchase.tenantId, purchase.id);
  broadcastCreditsUpdated(c, purchase.tenantId, balanceCents);
  return c.json({ received: true });
});

export default router;
