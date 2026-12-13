import Stripe from 'stripe';
import type { HeliaDBClient } from '../../db';

const LOOKUP = 'altare_plus_team_usd_monthly_v1';
export async function plusPrice(stripe: Stripe) {
  const existing = await stripe.prices.list({ lookup_keys: [LOOKUP], active: true, limit: 1 });
  if (existing.data[0]) {
    const price = existing.data[0];
    if (
      price.unit_amount !== 799 ||
      price.currency !== 'usd' ||
      price.recurring?.interval !== 'month' ||
      price.recurring.interval_count !== 1
    )
      throw new Error('Unexpected Nexus-Schokr Plus price configuration');
    return price;
  }
  const product = await stripe.products.create(
    { name: 'Nexus-Schokr Plus', metadata: { application: 'altare-console', plan: 'plus' } },
    { idempotencyKey: 'altare-plus-product-v1' },
  );
  return stripe.prices.create(
    { product: product.id, currency: 'usd', unit_amount: 799, recurring: { interval: 'month' }, lookup_key: LOOKUP },
    { idempotencyKey: 'altare-plus-price-v1' },
  );
}

/** Retrieve current provider state so retries and delayed events cannot roll a subscription backwards. */
export async function syncSubscription(client: HeliaDBClient, stripe: Stripe, subscriptionId: string) {
  const subscription = await stripe.subscriptions.retrieve(subscriptionId, { expand: ['latest_invoice'] });
  if (subscription.metadata.application !== 'altare-console' || subscription.metadata.plan !== 'plus') return false;
  const tenantId = subscription.metadata.tenantId;
  const [team] = await client`SELECT stripeCustomerId FROM tenants WHERE id = ${tenantId}`;
  const customerId = typeof subscription.customer === 'string' ? subscription.customer : subscription.customer.id;
  if (!team || team.stripeCustomerId !== customerId) throw new Error('Subscription customer does not match team');
  const item = subscription.items.data[0];
  if (
    subscription.items.data.length !== 1 ||
    item?.price.lookup_key !== LOOKUP ||
    item.price.currency !== 'usd' ||
    item.price.unit_amount !== 799 ||
    item.quantity !== 1
  )
    throw new Error('Subscription price does not match Nexus-Schokr Plus');
  const invoice = subscription.latest_invoice;
  // Never grant a trial, incomplete checkout, or an unpaid future billing period.
  const paidUntil =
    invoice && typeof invoice !== 'string' && invoice.status === 'paid' && invoice.amount_paid >= 799
      ? new Date(item.current_period_end * 1000).toISOString()
      : null;
  await client.begin(async (handle) => {
    const tx = handle as HeliaDBClient;
    const [previous] =
      await tx`SELECT subscriptionId, status, paidUntil, manualOverride FROM team_subscriptions WHERE tenantId = ${tenantId}`;
    // A staff-issued manual plan stays authoritative until a real paid subscription replaces it.
    if (previous?.manualOverride && subscription.status !== 'active') return;
    if (
      previous?.subscriptionId === subscriptionId &&
      previous.status === 'canceled' &&
      subscription.status !== 'canceled'
    )
      return;
    if (previous?.subscriptionId && previous.subscriptionId !== subscriptionId && subscription.status === 'canceled')
      return;
    if (
      previous?.subscriptionId &&
      previous.subscriptionId !== subscriptionId &&
      ['active', 'past_due'].includes(String(previous.status)) &&
      new Date(String(previous.paidUntil)).getTime() > Date.now()
    )
      throw new Error('Team already has a paid subscription');
    const expiry = paidUntil || (previous?.subscriptionId === subscriptionId ? previous.paidUntil : null);
    await tx`INSERT INTO team_subscriptions ${tx([{ tenantId, subscriptionId, status: subscription.status, paidUntil: expiry, cancelAtPeriodEnd: subscription.cancel_at_period_end, manualOverride: 0, updatedAt: new Date().toISOString() }])} ON CONFLICT(tenantId) DO UPDATE SET subscriptionId = ${subscriptionId}, status = ${subscription.status}, paidUntil = ${expiry}, cancelAtPeriodEnd = ${subscription.cancel_at_period_end}, manualOverride = FALSE, updatedAt = ${new Date().toISOString()}`;
  });
  return true;
}
