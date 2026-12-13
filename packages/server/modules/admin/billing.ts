import { Hono } from 'hono';
import { z } from 'zod';
import Stripe from 'stripe';
import type { Context } from 'hono';
import type { AppEnv } from '../../lib/hono-env';
import type { HeliaDBClient } from '../../db';
import { createAuditService } from '../../lib/audit';
import { WalletError } from '../../lib/wallet/service';
import { getTeamPlan, subscriptionActive } from '../../lib/plus';
import { syncSubscription } from '../../lib/billing/subscriptions';
import {
  clearPlusLocationGrace,
  getPlusLocationGrace,
  plusLocationGraceUntil,
  reconcilePlusLocationAccess,
  startPlusLocationGrace,
} from '../../lib/plus-location';

const router = new Hono<AppEnv>();
const reasonSchema = z.string().trim().min(8).max(512);
const filters = ['all', 'plus', 'free', 'past_due', 'canceled', 'grace'] as const;

function paging(c: Context<AppEnv>) {
  const page = Math.max(1, Math.min(10000, Math.trunc(Number(c.req.query('page')) || 1)));
  return { page, offset: (page - 1) * 25, q: `%${(c.req.query('q') || '').trim().slice(0, 100).toLowerCase()}%` };
}
async function body<S extends z.ZodType>(c: Context<AppEnv>, schema: S): Promise<z.infer<S>> {
  const parsed = schema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) throw new WalletError('Enter valid values and a reason of 8–512 characters.');
  return parsed.data;
}
function log(
  c: Context<AppEnv>,
  tx: HeliaDBClient,
  operation: string,
  metadata: Record<string, unknown>,
  tenantId?: string,
) {
  return createAuditService({ client: tx }, c.get('db').adapter).log(c.get('adminUserId'), 'account:update', 'user', {
    tenantId,
    metadata: { admin: true, operation, ...metadata },
  });
}
router.onError((error, c) => {
  if (error instanceof WalletError) return c.json({ error: error.message }, error.status);
  console.error('[Admin billing]', error);
  return c.json({ error: 'Unable to complete this billing action. Refresh before retrying.' }, 502);
});

router.get('/billing/subscriptions', async (c) => {
  const { client } = c.get('db');
  const { page, offset, q } = paging(c);
  const raw = c.req.query('state') || 'all';
  const state = (filters as readonly string[]).includes(raw) ? raw : 'all';
  const now = new Date().toISOString();
  const plus = client`(ts.status IN ('active','past_due') AND ts.paidUntil IS NOT NULL AND ts.paidUntil > ${now})`;
  const grace = client`(g.startedAt IS NOT NULL AND NOT ${plus})`;
  const where = client`(LOWER(t.name) LIKE ${q} OR LOWER(COALESCE(u.username,'')) LIKE ${q} OR LOWER(u.email) LIKE ${q}) AND (${state}='all' OR (${state}='plus' AND ${plus}) OR (${state}='free' AND NOT ${plus}) OR (${state}='past_due' AND ts.status='past_due') OR (${state}='canceled' AND ts.status='canceled') OR (${state}='grace' AND ${grace}))`;
  const [rows, [count]] = await Promise.all([
    client`SELECT t.id,t.name,t.ownerUserId,u.username AS owner,u.email,t.packageId,ts.status,ts.paidUntil,ts.cancelAtPeriodEnd,ts.manualOverride,ts.subscriptionId,ts.updatedAt,g.startedAt AS graceStartedAt,
      (SELECT COUNT(*) FROM servers s WHERE s.tenantId=t.id AND s.locationId IN (SELECT locationId FROM location_access WHERE plusOnly=TRUE)) AS plusLocationServers
      FROM tenants t JOIN users u ON u.id=t.ownerUserId
      LEFT JOIN team_subscriptions ts ON ts.tenantId=t.id
      LEFT JOIN plus_location_grace g ON g.tenantId=t.id
      WHERE ${where} ORDER BY t.createdAt DESC,t.id LIMIT 25 OFFSET ${offset}`,
    client`SELECT COUNT(*) AS total FROM tenants t JOIN users u ON u.id=t.ownerUserId
      LEFT JOIN team_subscriptions ts ON ts.tenantId=t.id
      LEFT JOIN plus_location_grace g ON g.tenantId=t.id WHERE ${where}`,
  ]);
  return c.json({
    items: (rows as Array<Record<string, unknown>>).map((row) => ({
      ...row,
      plus: subscriptionActive({ status: row.status, paidUntil: row.paidUntil }),
      graceUntil: row.graceStartedAt ? plusLocationGraceUntil(String(row.graceStartedAt)) : null,
    })),
    total: Number(count.total),
    page,
    configured: !!c.get('config').billing?.stripe?.secretKey,
  });
});

router.get('/billing/subscriptions/:tenantId', async (c) => {
  const { client } = c.get('db');
  const tenantId = c.req.param('tenantId');
  const [team] = await client`SELECT id,name,ownerUserId,packageId,stripeCustomerId FROM tenants WHERE id=${tenantId}`;
  if (!team) throw new WalletError('Team not found', 404);
  const [subscription] = await client`SELECT * FROM team_subscriptions WHERE tenantId=${tenantId}`;
  const grace = await getPlusLocationGrace(client, tenantId);
  const names = new Map((c.get('config').locations || []).map((location) => [location.id, location.name]));
  const key = c.get('config').billing?.stripe?.secretKey;
  let stripe: Record<string, unknown> | null = null;
  if (key && subscription?.subscriptionId) {
    try {
      const remote = await new Stripe(key, { timeout: 10000, maxNetworkRetries: 1 }).subscriptions.retrieve(
        String(subscription.subscriptionId),
      );
      stripe = {
        status: remote.status,
        cancelAtPeriodEnd: remote.cancel_at_period_end,
        currentPeriodEnd: remote.items.data[0]?.current_period_end
          ? new Date(remote.items.data[0].current_period_end * 1000).toISOString()
          : null,
      };
    } catch {
      stripe = null;
    }
  }
  return c.json({
    team,
    subscription: subscription ?? null,
    plan: await getTeamPlan(client, tenantId),
    grace: {
      ...grace,
      servers: grace.servers.map((server) => ({
        ...server,
        locationName: names.get(server.locationId) || 'Plus-only location',
      })),
    },
    stripe,
    configured: !!key,
  });
});

router.post('/billing/subscriptions/:tenantId/plan', async (c) => {
  const input = await body(
    c,
    z
      .object({
        plan: z.enum(['plus', 'free']),
        days: z.number().int().min(1).max(3650).optional(),
        cancelStripe: z.boolean().optional(),
        reason: reasonSchema,
      })
      .strict(),
  );
  const { client } = c.get('db');
  const tenantId = c.req.param('tenantId');
  const [team] = await client`SELECT id FROM tenants WHERE id=${tenantId}`;
  if (!team) throw new WalletError('Team not found', 404);
  const [existing] = await client`SELECT subscriptionId FROM team_subscriptions WHERE tenantId=${tenantId}`;
  if (existing?.subscriptionId) {
    const key = c.get('config').billing?.stripe?.secretKey;
    if (!key) throw new WalletError('Stripe is not configured, so the existing subscription cannot be changed.', 409);
    if (!input.cancelStripe)
      throw new WalletError(
        'This team has a Stripe subscription. Confirm cancelling it before changing the plan.',
        409,
      );
    try {
      await new Stripe(key, { timeout: 10000, maxNetworkRetries: 1 }).subscriptions.cancel(
        String(existing.subscriptionId),
        { prorate: false },
      );
    } catch (error) {
      const code = error instanceof Stripe.errors.StripeError ? error.code : undefined;
      if (code !== 'resource_missing') throw error;
    }
  }
  const now = new Date();
  const paidUntil =
    input.plan === 'plus'
      ? new Date(now.getTime() + (input.days ?? 30) * 24 * 60 * 60 * 1000).toISOString()
      : now.toISOString();
  await client.begin(async (handle) => {
    const tx = handle as HeliaDBClient;
    await tx`UPDATE tenants SET updatedAt=updatedAt WHERE id=${tenantId}`;
    const [before] = await tx`SELECT * FROM team_subscriptions WHERE tenantId=${tenantId}`;
    await tx`INSERT INTO team_subscriptions ${tx([
      {
        tenantId,
        subscriptionId: null,
        status: input.plan === 'plus' ? 'active' : 'inactive',
        paidUntil,
        cancelAtPeriodEnd: false,
        manualOverride: 1,
        checkoutSessionId: null,
        updatedAt: now.toISOString(),
      },
    ])} ON CONFLICT(tenantId) DO UPDATE SET subscriptionId=NULL, status=${input.plan === 'plus' ? 'active' : 'inactive'}, paidUntil=${paidUntil}, cancelAtPeriodEnd=FALSE, manualOverride=TRUE, checkoutSessionId=NULL, updatedAt=${now.toISOString()}`;
    await log(
      c,
      tx,
      'billing.plan',
      { before: before ?? null, plan: input.plan, days: input.days ?? null, paidUntil, reason: input.reason },
      tenantId,
    );
  });
  if (input.plan === 'plus') await clearPlusLocationGrace(client, tenantId);
  else await startPlusLocationGrace(client, tenantId);
  const grace = await reconcilePlusLocationAccess(client, c.get('ptero'), tenantId, c.get('audit'));
  c.get('sseBroadcaster')?.broadcast({ type: 'resources_updated', tenantId, data: { tenantId } });
  return c.json({ ok: true, plan: await getTeamPlan(client, tenantId), grace });
});

router.post('/billing/subscriptions/:tenantId/cancel', async (c) => {
  const input = await body(c, z.object({ when: z.enum(['now', 'period_end']), reason: reasonSchema }).strict());
  const { client } = c.get('db');
  const tenantId = c.req.param('tenantId');
  const key = c.get('config').billing?.stripe?.secretKey;
  if (!key) throw new WalletError('Billing is not configured.', 409);
  const [subscription] = await client`SELECT subscriptionId FROM team_subscriptions WHERE tenantId=${tenantId}`;
  if (!subscription?.subscriptionId) throw new WalletError('This team has no Stripe subscription.', 409);
  const stripe = new Stripe(key, { timeout: 10000, maxNetworkRetries: 1 });
  if (input.when === 'now') await stripe.subscriptions.cancel(String(subscription.subscriptionId), { prorate: false });
  else await stripe.subscriptions.update(String(subscription.subscriptionId), { cancel_at_period_end: true });
  await syncSubscription(client, stripe, String(subscription.subscriptionId));
  await log(
    c,
    client,
    'billing.subscription.cancel',
    {
      subscriptionId: subscription.subscriptionId,
      when: input.when,
      reason: input.reason,
    },
    tenantId,
  );
  const grace = await reconcilePlusLocationAccess(client, c.get('ptero'), tenantId, c.get('audit'));
  return c.json({ ok: true, plan: await getTeamPlan(client, tenantId), grace });
});

router.post('/billing/subscriptions/:tenantId/sync', async (c) => {
  const input = await body(c, z.object({ reason: reasonSchema }).strict());
  const { client } = c.get('db');
  const tenantId = c.req.param('tenantId');
  const key = c.get('config').billing?.stripe?.secretKey;
  if (!key) throw new WalletError('Billing is not configured.', 409);
  const [team] = await client`SELECT stripeCustomerId FROM tenants WHERE id=${tenantId}`;
  if (!team) throw new WalletError('Team not found', 404);
  const [subscription] = await client`SELECT subscriptionId FROM team_subscriptions WHERE tenantId=${tenantId}`;
  const stripe = new Stripe(key, { timeout: 10000, maxNetworkRetries: 1 });
  let subscriptionId = subscription?.subscriptionId ? String(subscription.subscriptionId) : null;
  if (!subscriptionId && team.stripeCustomerId) {
    const remote = await stripe.subscriptions.list({
      customer: String(team.stripeCustomerId),
      status: 'all',
      limit: 100,
    });
    subscriptionId =
      remote.data.find(
        (item) =>
          item.metadata.application === 'altare-console' &&
          item.metadata.plan === 'plus' &&
          !['canceled', 'incomplete_expired'].includes(item.status),
      )?.id ?? null;
  }
  if (subscriptionId) await syncSubscription(client, stripe, subscriptionId);
  await log(c, client, 'billing.subscription.sync', { subscriptionId, reason: input.reason }, tenantId);
  const grace = await reconcilePlusLocationAccess(client, c.get('ptero'), tenantId, c.get('audit'));
  return c.json({ ok: true, synced: !!subscriptionId, plan: await getTeamPlan(client, tenantId), grace });
});

export default router;
