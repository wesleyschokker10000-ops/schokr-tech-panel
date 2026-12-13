import { expect, test } from 'bun:test';
import { verifyRecoverablePurchase } from '../lib/billing/recovery';
import type { PurchaseRow } from '../lib/billing/types';
const order = {
  id: 'order',
  tenantId: 'team',
  stripeSessionId: 'cs_order',
  stripePaymentIntentId: null,
  amountUsdCents: 500,
  currency: 'usd',
  creditsCents: 375000,
  status: 'pending',
  createdAt: new Date().toISOString(),
  completedAt: null,
} satisfies PurchaseRow;
function provider(session: Record<string, unknown> = {}, payment: Record<string, unknown> = {}) {
  const calls: string[] = [];
  return {
    calls,
    api: {
      checkout: {
        sessions: {
          retrieve: async (id: string) => {
            calls.push('session:' + id);
            return {
              payment_status: 'paid',
              payment_intent: 'pi_order',
              amount_total: 500,
              currency: 'usd',
              ...session,
            };
          },
        },
      },
      paymentIntents: {
        retrieve: async (id: string) => {
          calls.push('intent:' + id);
          return {
            status: 'succeeded',
            amount_received: 500,
            currency: 'usd',
            latest_charge: { refunded: false, amount_refunded: 0, disputed: false, paid: true },
            ...payment,
          };
        },
      },
    } as unknown as Parameters<typeof verifyRecoverablePurchase>[0],
  };
}
test('fulfilment recovery only retrieves the existing payment and verifies exact amount and currency', async () => {
  const p = provider();
  await verifyRecoverablePurchase(p.api, order, 'usd');
  expect(p.calls).toEqual(['session:cs_order', 'intent:pi_order']);
  for (const session of [{ payment_status: 'unpaid' }, { amount_total: 501 }, { currency: 'eur' }])
    await expect(verifyRecoverablePurchase(provider(session).api, order, 'usd')).rejects.toThrow();
});
test('refunded, disputed, incomplete, mismatched, or unverifiable charges cannot be recovered', async () => {
  for (const charge of [
    { refunded: true, amount_refunded: 500, paid: true },
    { refunded: false, amount_refunded: 100, paid: true },
    { disputed: true, paid: true },
    { paid: false },
    null,
    'ch_unexpanded',
  ])
    await expect(
      verifyRecoverablePurchase(provider({}, { latest_charge: charge }).api, order, 'usd'),
    ).rejects.toThrow();
  for (const patch of [{ status: 'processing' }, { amount_received: 499 }, { currency: 'eur' }])
    await expect(verifyRecoverablePurchase(provider({}, patch).api, order, 'usd')).rejects.toThrow();
  await expect(
    verifyRecoverablePurchase(provider().api, { ...order, stripePaymentIntentId: 'pi_different' }, 'usd'),
  ).rejects.toThrow();
  await expect(verifyRecoverablePurchase(provider({ payment_intent: null }).api, order, 'usd')).rejects.toThrow();
});
