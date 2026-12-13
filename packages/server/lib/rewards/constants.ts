// Compatibility exports keep API consumers and the tested policy on the same constants.
export {
  DAILY_REWARD_CENTS,
  STREAK_BONUS_PER_DAY_CENTS,
  STREAK_BONUS_MAX_CENTS,
  AFK_RATE_PER_MINUTE_CENTS,
  AFK_INTERVAL_MS as ACCRUAL_INTERVAL_MS,
  PARTY_THRESHOLD,
  PARTY_STEP,
  PARTY_MAX_MULTIPLIER,
} from '@heliactyl/economy';

export const REFERRAL_NEW_USER_CENTS = 10_000;
export const REFERRAL_REFERRER_CENTS = 5_000;
export const REFERRAL_MAX_PER_24H = 10;
