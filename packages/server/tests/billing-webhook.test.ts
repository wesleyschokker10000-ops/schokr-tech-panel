import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import Stripe from 'stripe';
import { makeTestApp } from './helpers';
import { assertPaidAmount } from '../lib/billing/validation';
import type { LiveUpdateData } from '../lib/sse-broadcast';

const secret = 'whsec_hermetic_verification_only';
const stripe = new Stripe('sk_test_offline_signature_only');
let fixture: Awaited<ReturnType<typeof makeTestApp>>;
let tenantId: string;
beforeEach(async () => {
  fixture = await makeTestApp({
    jobs: { enabled: false },
    billing: {
      creditsPerUsd: 750,
      currency: 'usd',
      stripe: { secretKey: 'sk_test_offline_signature_only', webhookSecret: secret },
    },
  });
  const userId = crypto.randomUUID();
  tenantId = crypto.randomUUID();
  await fixture.db.client`INSERT INTO users ${fixture.db.client([{ id: userId }])}`;
  await fixture.db
    .client`INSERT INTO tenants ${fixture.db.client([{ id: tenantId, ownerUserId: userId, name: 'Payment', packageId: 'free' }])}`;
  await fixture.db.client`INSERT INTO billing_purchases ${fixture.db.client([
    {
      id: 'order',
      tenantId,
      stripeSessionId: 'cs_test_altare',
      amountUsdCents: 500,
      currency: 'usd',
      creditsCents: 375000,
      status: 'pending',
    },
  ])}`;
});
afterEach(async () => {
  await fixture.dispose();
});
function payload(fields: Record<string, unknown> = {}, type = 'checkout.session.completed') {
  return JSON.stringify({
    id: 'evt_test',
    object: 'event',
    type,
    data: { object: { id: 'cs_test_altare', payment_status: 'paid', amount_total: 500, currency: 'usd', ...fields } },
  });
}
async function webhook(body: string, signature?: string) {
  signature ??= await stripe.webhooks.generateTestHeaderStringAsync({ payload: body, secret });
  return fixture.app.request('/api/billing/webhook', {
    method: 'POST',
    headers: { 'stripe-signature': signature, 'content-type': 'application/json' },
    body,
  });
}
async function balance() {
  return Number((await fixture.db.client`SELECT creditsCents FROM tenants WHERE id = ${tenantId}`)[0].creditsCents);
}
async function expectAcknowledgment(response: Response) {
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ received: true });
}
async function expectPaymentError(response: Response, status: number) {
  expect(response.status).toBe(status);
  // Clients and webhook operators need a useful explanation, including for rejected signed requests.
  expect(await response.json()).toMatchObject({ error: expect.stringMatching(/\S/) });
}

describe('signed payment fulfillment and recovery', () => {
  test('concurrent and duplicate deliveries fulfill a paid order exactly once without a browser session', async () => {
    const updates: LiveUpdateData[] = [];
    fixture.services.sseBroadcaster.on('update', (update: LiveUpdateData) => updates.push(update));
    const responses = await Promise.all(Array.from({ length: 8 }, () => webhook(payload())));
    for (const response of responses) await expectAcknowledgment(response);
    expect(await balance()).toBe(431250);
    expect(await fixture.db.client`SELECT * FROM wallet_transactions`).toHaveLength(1);
    expect((await fixture.db.client`SELECT status, creditsCents FROM billing_purchases`)[0]).toEqual({
      status: 'paid',
      creditsCents: 431250,
    });
    expect(updates).toContainEqual({
      type: 'credits_updated',
      tenantId,
      data: { tenantId, balanceCents: 431250 },
    });
  });
  test('invalid signatures, tampering, and stale timestamps cannot credit a wallet', async () => {
    const original = payload();
    const valid = await stripe.webhooks.generateTestHeaderStringAsync({ payload: original, secret });
    await expectPaymentError(await webhook(original, 'invalid'), 400);
    await expectPaymentError(await webhook(payload({ amount_total: 999 }), valid), 400);
    const expired = await stripe.webhooks.generateTestHeaderStringAsync({
      payload: original,
      secret,
      timestamp: Math.floor(Date.now() / 1000) - 1000,
    });
    await expectPaymentError(await webhook(original, expired), 400);
    expect(await balance()).toBe(0);
    expect(await fixture.db.client`SELECT * FROM wallet_transactions`).toHaveLength(0);
  });
  test.each([{ amount_total: 499 }, { amount_total: 500.5 }, { currency: 'eur' }, { currency: null }])(
    'verified but mismatched order data is rejected: %j',
    async (fields) => {
      await expectPaymentError(await webhook(payload(fields)), 400);
      expect(await balance()).toBe(0);
      expect((await fixture.db.client`SELECT status FROM billing_purchases`)[0].status).toBe('pending');
    },
  );
  test('an unpaid completion is deferred until a later successful asynchronous payment', async () => {
    await expectAcknowledgment(await webhook(payload({ payment_status: 'unpaid' })));
    expect(await balance()).toBe(0);
    await expectAcknowledgment(await webhook(payload({}, 'checkout.session.async_payment_succeeded')));
    expect(await balance()).toBe(431250);
  });
  test('a ledger outage leaves the order pending so a provider retry can safely recover', async () => {
    await fixture.db.client.unsafe(
      "CREATE TRIGGER refuse_payment BEFORE INSERT ON wallet_transactions BEGIN SELECT RAISE(ABORT, 'ledger offline'); END",
    );
    await expectPaymentError(await webhook(payload()), 500);
    expect(await balance()).toBe(0);
    expect((await fixture.db.client`SELECT status FROM billing_purchases`)[0].status).toBe('pending');
    await fixture.db.client.unsafe('DROP TRIGGER refuse_payment');
    await expectAcknowledgment(await webhook(payload()));
    expect(await balance()).toBe(431250);
    expect(await fixture.db.client`SELECT * FROM wallet_transactions`).toHaveLength(1);
  });
  test('unsupported event types and payments for other products leave the wallet unchanged', async () => {
    await fixture.db.client`UPDATE billing_purchases SET stripePaymentIntentId = 'pi_test' WHERE id = 'order'`;
    await expectAcknowledgment(
      await webhook(payload({ id: 'pi_test', status: 'succeeded', amount_received: 500 }, 'customer.updated')),
    );
    await expectAcknowledgment(await webhook(payload({ id: 'cs_some_other_product' })));
    expect(await balance()).toBe(0);
  });
  test('legacy payment intent confirmations use the same fulfillment transaction', async () => {
    await fixture.db
      .client`UPDATE billing_purchases SET stripePaymentIntentId = 'pi_test', stripeSessionId = NULL WHERE id = 'order'`;
    const event = payload({ id: 'pi_test', status: 'succeeded', amount_received: 500 }, 'payment_intent.succeeded');
    await expectAcknowledgment(await webhook(event));
    await expectAcknowledgment(await webhook(event));
    expect(await balance()).toBe(431250);
  });
});

test('an incomplete webhook configuration and missing signatures fail closed', async () => {
  const request = () => fixture.app.request('/api/billing/webhook', { method: 'POST', body: payload() });
  await expectPaymentError(await request(), 400);
  fixture.config.billing!.stripe!.webhookSecret = '';
  await expectPaymentError(await webhook(payload()), 503);
  fixture.config.billing!.stripe!.webhookSecret = secret;
  fixture.config.billing!.stripe!.secretKey = '';
  await expectPaymentError(await webhook(payload()), 503);
  fixture.config.billing = undefined;
  await expectPaymentError(await webhook(payload()), 503);
});
test('non-successful intents and malformed signed payloads cannot credit a wallet', async () => {
  await fixture.db.client`UPDATE billing_purchases SET stripePaymentIntentId = 'pi_test' WHERE id = 'order'`;
  await expectAcknowledgment(
    await webhook(payload({ id: 'pi_test', status: 'processing', amount_received: 500 }, 'payment_intent.succeeded')),
  );
  await expectPaymentError(await webhook('{malformed'), 400);
  expect(await balance()).toBe(0);
});
test('legacy orders without a stored currency use the configured currency and remain idempotent', async () => {
  await fixture.db.client`UPDATE billing_purchases SET currency = NULL WHERE id = 'order'`;
  await expectAcknowledgment(await webhook(payload({ currency: 'USD' })));
  expect(await balance()).toBe(431250);
});
test('a legacy order uses its configured non-dollar currency rather than a hardcoded fallback', async () => {
  fixture.config.billing!.currency = 'eur';
  await fixture.db.client`UPDATE billing_purchases SET currency = NULL WHERE id = 'order'`;
  await expectPaymentError(await webhook(payload({ currency: 'usd' })), 400);
  await expectAcknowledgment(await webhook(payload({ currency: 'EUR' })));
  expect(await balance()).toBe(431250);
});
test('legacy amount validation defaults to USD when no currency configuration exists', () => {
  const order = { amountUsdCents: 500, currency: null };
  expect(() => assertPaidAmount(order, 500, 'USD')).not.toThrow();
  expect(() => assertPaidAmount(order, 500, 'eur')).toThrow(/\S/);
});
