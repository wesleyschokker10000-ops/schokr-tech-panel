export const DAILY_REWARD_CENTS = 7_500;
export const STREAK_BONUS_PER_DAY_CENTS = 500;
export const STREAK_BONUS_MAX_CENTS = 5_000;
export const AFK_RATE_PER_MINUTE_CENTS = 35;
export const AFK_PRESENCE_TTL_MS = 70_000;
export const AFK_INTERVAL_MS = 60_000;
export const PARTY_THRESHOLD = 3;
export const PARTY_STEP = 0.1;
export const PARTY_MAX_MULTIPLIER = 2;

/** A UTC period is independent of the application's host timezone and DST changes. */
export function utcDay(now: Date): string {
  return now.toISOString().slice(0, 10);
}

/** Preview a single identity's next daily reward without changing any persisted state. */
export function dailyReward(lastClaimDay: string | null, previousStreak: number, now: Date) {
  const today = utcDay(now);
  const yesterday = utcDay(new Date(now.getTime() - 86_400_000));
  const streak =
    (lastClaimDay === yesterday || lastClaimDay === today) && Number.isSafeInteger(previousStreak) && previousStreak > 0
      ? previousStreak
      : 0;
  const streakBonusCents = Math.min(streak * STREAK_BONUS_PER_DAY_CENTS, STREAK_BONUS_MAX_CENTS);
  return {
    canClaim: lastClaimDay === null || lastClaimDay < today,
    currentStreak: streak,
    newStreak: streak + 1,
    baseRewardCents: DAILY_REWARD_CENTS,
    streakBonusCents,
    totalRewardCents: DAILY_REWARD_CENTS + streakBonusCents,
  };
}

/** Party bonuses affect the per-user rate and stop growing at twice the base rate. */
export function afkAward(activeUsers: number): number {
  if (!Number.isSafeInteger(activeUsers) || activeUsers <= 0) return 0;
  return Math.round(
    AFK_RATE_PER_MINUTE_CENTS *
      Math.min(PARTY_MAX_MULTIPLIER, 1 + Math.max(0, activeUsers - PARTY_THRESHOLD) * PARTY_STEP),
  );
}

/** A heartbeat cannot mint offline time or award a minute more than once. */
export function canAccrueAfk(lastAwardAt: number, expiresAt: number, now: number): boolean {
  return (
    Number.isFinite(lastAwardAt) &&
    Number.isFinite(expiresAt) &&
    Number.isFinite(now) &&
    expiresAt >= now &&
    lastAwardAt <= now - AFK_INTERVAL_MS
  );
}
