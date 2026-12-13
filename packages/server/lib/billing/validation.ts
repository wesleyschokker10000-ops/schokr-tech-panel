import type { PurchaseRow } from './types';
import { WalletError } from '../wallet/service';

/** Match the verified provider payment to the persisted order, never a browser-supplied amount. */
export function assertPaidAmount(
  purchase: Pick<PurchaseRow, 'amountUsdCents' | 'currency'>,
  amount: number | null,
  currency: string | null,
  legacyCurrency = 'usd',
) {
  if (
    !Number.isSafeInteger(amount) ||
    amount !== Number(purchase.amountUsdCents) ||
    currency?.toLowerCase() !== (purchase.currency || legacyCurrency).toLowerCase()
  ) {
    throw new WalletError('Payment amount or currency does not match the purchase');
  }
}
