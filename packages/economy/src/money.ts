/** Upper bound below the signed SQL INTEGER limit, shared by every credit boundary. */
export const MAX_BALANCE_CENTS = 2_000_000_000;

/** Accept exact integer cents; coercion and rounding can silently change an instruction. */
export function assertCents(value: unknown, minimum = 0): asserts value is number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < minimum || value > MAX_BALANCE_CENTS) {
    throw new RangeError('Amount must be an integer number of cents within the supported range');
  }
}

/** Calculate a bounded credit without permitting overflow or a negative starting balance. */
export function creditBalance(balance: number, amount: number): number {
  assertCents(balance);
  assertCents(amount, 1);
  const next = balance + amount;
  assertCents(next);
  return next;
}

/** Calculate a debit that can never overdraw a wallet. */
export function debitBalance(balance: number, amount: number): number {
  assertCents(balance);
  assertCents(amount, 1);
  const next = balance - amount;
  assertCents(next);
  return next;
}

/** Simple daily interest in integer basis points, with the fractional cent rounded down once. */
export function interestForDays(principalCents: number, basisPoints: number, days: number): number {
  assertCents(principalCents);
  if (!Number.isSafeInteger(basisPoints) || basisPoints < 1 || basisPoints > 300)
    throw new RangeError('Invalid interest rate');
  if (!Number.isSafeInteger(days) || days < 1) throw new RangeError('Invalid interest period');
  const interest = Number((BigInt(principalCents) * BigInt(basisPoints) * BigInt(days)) / 10_000n);
  assertCents(interest);
  return interest;
}
