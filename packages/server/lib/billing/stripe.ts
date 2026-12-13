/**
 * Stripe customer and utility functions for billing
 */
import type { Context } from 'hono';
import type { AppEnv } from '../hono-env';
import type Stripe from 'stripe';

/**
 * Get or create a Stripe customer for the given tenant
 */
export async function getOrCreateStripeCustomer(c: Context<AppEnv>, stripe: Stripe, tenantId: string) {
  const { client } = c.get('db');
  const [t] = await client`SELECT id, name, stripeCustomerId FROM tenants WHERE id = ${tenantId} LIMIT 1`;
  if (!t) throw new Error('Tenant not found');
  let customerId = t.stripeCustomerId as string | null;
  if (!customerId) {
    const customer = await stripe.customers.create(
      {
        name: t.name || undefined,
        metadata: { tenantId },
      },
      { idempotencyKey: `altare-team-customer:${tenantId}` },
    );
    customerId = customer.id;
    await client`UPDATE tenants SET stripeCustomerId = ${customerId} WHERE id = ${tenantId}`;
  }
  return customerId;
}
