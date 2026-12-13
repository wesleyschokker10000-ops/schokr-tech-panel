/** Heuristics create review evidence; they never confiscate funds or automatically ban users. */
export function economySignals(untrustedInflowCents: number, distinctSenders: number): string[] {
  const signals: string[] = [];
  if (untrustedInflowCents > 500_000) signals.push('rapid_reward_inflow');
  if (distinctSenders >= 8) signals.push('many_transfer_sources');
  return signals;
}

/** Provenance is stored separately from display text, which is not a security boundary. */
export function isUntrustedCredit(source: string): boolean {
  return source === 'daily_reward' || source === 'referral_reward' || source === 'afk_reward';
}
