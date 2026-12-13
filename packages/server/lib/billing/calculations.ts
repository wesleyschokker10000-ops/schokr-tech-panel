/**
 * Credit calculation and bonus utilities
 */

/**
 * Calculate credits from USD cents
 */
export function calculateCreditsCents(amountUsdCents: number, creditsPerUsd: number): number {
  return Math.round((amountUsdCents / 100) * creditsPerUsd * 100);
}
