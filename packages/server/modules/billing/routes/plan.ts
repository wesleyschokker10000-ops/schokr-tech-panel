import { withSnapshotLock } from '../../../lib/team-snapshots';
import { requireMember as requireTeamMember } from '../../../lib/tenants/auth';
import { Hono } from 'hono';
import Stripe from 'stripe';
import type { AppEnv } from '../../../lib/hono-env';
import { requireMember } from '../../../lib/billing/auth';
import { getOrCreateStripeCustomer } from '../../../lib/billing/stripe';
import { getOriginFromRequest } from '../../../lib/billing/utils';
import { plusPrice, syncSubscription } from '../../../lib/billing/subscriptions';
import { getTeamPlan } from '../../../lib/plus';
import {
  getPlusLocationGrace,
  PLUS_LOCATION_GRACE_DAYS,
  reconcilePlusLocationAccess,
} from '../../../lib/plus-location';

const router = new Hono<AppEnv>();
router.use('/:tenantId/billing/subscribe', async (c, next) => {
  if (c.req.method !== 'POST') return next();
  return withSnapshotLock(`billing:${c.req.param('tenantId')}`, () => next());
});
router.get('/:tenantId/plan', async (c) => {
  const tenantId = c.req.param('tenantId');
  if (!(await requireTeamMember(c, tenantId))) return c.json({ error: 'Forbidden' }, 403);
  return c.json(await getTeamPlan(c.get('db').client, tenantId));
});
router.get('/:tenantId/billing/plus-location-grace', async (c) => {
  const tenantId = c.req.param('tenantId');
  const member = await requireTeamMember(c, tenantId);
  if (!member) return c.json({ error: 'Forbidden' }, 403);
  const state = await getPlusLocationGrace(c.get('db').client, tenantId);
  const names = new Map((c.get('config').locations || []).map((location) => [location.id, location.name]));
  const servers = state.servers.filter(
    (server) => member.access.serverIds === '*' || member.access.serverIds.includes(server.id),
  );
  return c.json({
    ...state,
    plus: (await getTeamPlan(c.get('db').client, tenantId)).plus,
    graceDays: PLUS_LOCATION_GRACE_DAYS,
    servers: servers.map((server) => ({
      ...server,
      locationName: names.get(server.locationId) || 'Plus-only location',
    })),
  });
});
router.get('/:tenantId/billing/plan', async (c) => {
  const tenantId = c.req.param('tenantId');
  if (!(await requireMember(c, tenantId))) return c.json({ error: 'Forbidden' }, 403);
  return c.json({
    ...(await getTeamPlan(c.get('db').client, tenantId)),
    configured: !!c.get('config').billing?.stripe?.secretKey,
  });
});
router.post('/:tenantId/billing/sync', async (c) => {
  const tenantId = c.req.param('tenantId');
  if (!(await requireMember(c, tenantId))) return c.json({ error: 'Forbidden' }, 403);
  const key = c.get('config').billing?.stripe?.secretKey;
  if (!key) return c.json({ error: 'Billing is not configured' }, 503);
  const { client } = c.get('db');
  const [row] =
    await client`SELECT subscriptionId, checkoutSessionId FROM team_subscriptions WHERE tenantId = ${tenantId}`;
  const stripe = new Stripe(key);
  let subscriptionId = row?.subscriptionId ? String(row.subscriptionId) : null;
  if (!subscriptionId && row?.checkoutSessionId) {
    const checkout = await stripe.checkout.sessions.retrieve(String(row.checkoutSessionId));
    if (checkout.metadata?.tenantId !== tenantId || checkout.metadata?.application !== 'altare-console')
      return c.json({ error: 'Checkout does not match team' }, 409);
    subscriptionId =
      typeof checkout.subscription === 'string' ? checkout.subscription : checkout.subscription?.id || null;
  }
  if (subscriptionId) await syncSubscription(client, stripe, subscriptionId);
  await reconcilePlusLocationAccess(client, c.get('ptero'), tenantId, c.get('audit'));
  return c.json(await getTeamPlan(client, tenantId));
});
router.post('/:tenantId/billing/subscribe', async (c) => {
  const tenantId = c.req.param('tenantId');
  if (!(await requireMember(c, tenantId))) return c.json({ error: 'Forbidden' }, 403);
  const key = c.get('config').billing?.stripe?.secretKey;
  if (!key) return c.json({ error: 'Billing is not configured' }, 503);
  const stripe = new Stripe(key);
  const customer = await getOrCreateStripeCustomer(c, stripe, tenantId);
  // A provider-side check protects against a delayed webhook or a second checkout tab.
  const subscriptions = await stripe.subscriptions.list({ customer, status: 'all', limit: 100 });
  const existing = subscriptions.data.find(
    (s) =>
      s.metadata.application === 'altare-console' &&
      s.metadata.plan === 'plus' &&
      !['canceled', 'incomplete_expired'].includes(s.status),
  );
  if (existing) {
    await syncSubscription(c.get('db').client, stripe, existing.id);
    await reconcilePlusLocationAccess(c.get('db').client, c.get('ptero'), tenantId, c.get('audit'));
    return c.json({ error: 'This team already has a subscription. Manage it from Billing.' }, 409);
  }
  const { client } = c.get('db');
  const [previous] = await client`SELECT checkoutSessionId FROM team_subscriptions WHERE tenantId = ${tenantId}`;
  if (previous?.checkoutSessionId) {
    const checkout = await stripe.checkout.sessions.retrieve(String(previous.checkoutSessionId));
    if (checkout.status === 'open' && checkout.url) return c.json({ url: checkout.url });
  }
  const price = await plusPrice(stripe);
  const origin = getOriginFromRequest(c);
  const session = await stripe.checkout.sessions.create(
    {
      mode: 'subscription',
      customer,
      line_items: [{ price: price.id, quantity: 1 }],
      subscription_data: { metadata: { application: 'altare-console', plan: 'plus', tenantId } },
      metadata: { tenantId, plan: 'plus', application: 'altare-console' },
      success_url: `${origin}/billing/plan?checkout=success`,
      cancel_url: `${origin}/billing/plan`,
      client_reference_id: tenantId,
    },
    { idempotencyKey: `altare-plus-checkout:${tenantId}:${Math.floor(Date.now() / 1800000)}` },
  );
  await client`INSERT INTO team_subscriptions (tenantId, checkoutSessionId) VALUES (${tenantId}, ${session.id}) ON CONFLICT(tenantId) DO UPDATE SET checkoutSessionId = ${session.id}`;
  return c.json({ url: session.url });
});
router.post('/:tenantId/billing/portal', async (c) => {
  const tenantId = c.req.param('tenantId');
  if (!(await requireMember(c, tenantId))) return c.json({ error: 'Forbidden' }, 403);
  const key = c.get('config').billing?.stripe?.secretKey;
  if (!key) return c.json({ error: 'Billing is not configured' }, 503);
  const stripe = new Stripe(key);
  const customer = await getOrCreateStripeCustomer(c, stripe, tenantId);
  // Explicit configuration allows invoices, payment methods, and end-of-period cancellation.
  const configurations = await stripe.billingPortal.configurations.list({ active: true, limit: 100 });
  let configuration = configurations.data.find((v) => v.metadata?.application === 'altare-console');
  if (!configuration)
    configuration = await stripe.billingPortal.configurations.create(
      {
        metadata: { application: 'altare-console' },
        business_profile: { headline: 'Manage your team billing' },
        features: {
          customer_update: { enabled: true, allowed_updates: ['email', 'address', 'tax_id'] },
          invoice_history: { enabled: true },
          payment_method_update: { enabled: true },
          subscription_cancel: { enabled: true, mode: 'at_period_end' },
        },
      },
      { idempotencyKey: 'altare-billing-portal-v1' },
    );
  const session = await stripe.billingPortal.sessions.create({
    customer,
    configuration: configuration.id,
    return_url: `${getOriginFromRequest(c)}/billing/plan`,
  });
  return c.json({ url: session.url });
});
router.get('/:tenantId/billing/invoices', async (c) => {
  const tenantId = c.req.param('tenantId');
  if (!(await requireMember(c, tenantId))) return c.json({ error: 'Forbidden' }, 403);
  const key = c.get('config').billing?.stripe?.secretKey;
  const [team] = await c.get('db').client`SELECT stripeCustomerId FROM tenants WHERE id = ${tenantId}`;
  if (!key || !team?.stripeCustomerId) return c.json({ items: [] });
  const invoices = await new Stripe(key).invoices.list({ customer: String(team.stripeCustomerId), limit: 100 });
  return c.json({
    items: invoices.data.map((i) => ({
      id: i.id,
      number: i.number,
      status: i.status,
      amountCents: i.total,
      currency: i.currency,
      createdAt: new Date(i.created * 1000).toISOString(),
      url: i.hosted_invoice_url,
      pdf: i.invoice_pdf,
    })),
  });
});
export default router;
