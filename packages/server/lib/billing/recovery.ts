import type Stripe from 'stripe';
import type { PurchaseRow } from './types';
import { assertPaidAmount } from './validation';
import { WalletError } from '../wallet/service';

/** Read the original payment only. Recovery must never create or confirm a new charge. */
export async function verifyRecoverablePurchase(
  stripe: Pick<Stripe, 'checkout' | 'paymentIntents'>,
  purchase: PurchaseRow,
  currency: string,
) {
  let intentId = purchase.stripePaymentIntentId;
  if (purchase.stripeSessionId) {
    const session = await stripe.checkout.sessions.retrieve(purchase.stripeSessionId);
    if (session.payment_status !== 'paid') throw new WalletError('The provider has not confirmed this payment.', 409);
    assertPaidAmount(purchase, session.amount_total, session.currency, currency);
    const linked =
      typeof session.payment_intent === 'string' ? session.payment_intent : (session.payment_intent?.id ?? null);
    if (intentId && linked !== intentId) throw new WalletError('Payment references do not match.', 409);
    intentId = linked;
  }
  if (!intentId) throw new WalletError('Payment has no verifiable charge.', 409);
  const payment = await stripe.paymentIntents.retrieve(intentId, { expand: ['latest_charge'] });
  assertPaidAmount(purchase, payment.amount_received, payment.currency, currency);
  const charge = payment.latest_charge;
  if (
    payment.status !== 'succeeded' ||
    !charge ||
    typeof charge === 'string' ||
    charge.refunded ||
    charge.amount_refunded > 0 ||
    charge.disputed ||
    !charge.paid
  )
    throw new WalletError('Refunded, disputed, or incomplete payments cannot be fulfilled.', 409);
}
