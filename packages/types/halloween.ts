export const HALLOWEEN_2026 = {
  id: 'halloween-2026',
  startsAt: '2026-10-24T00:00:00.000Z',
  endsAt: '2026-11-02T00:00:00.000Z',
  rewardCents: 50_000,
  bonusesCents: [75_000, 50_000, 25_000],
} as const;

/** Halloween credit sale: +25% credits until 1 November (inclusive). */
export const CREDIT_SALE = {
  bonusPercent: 25,
  endsAt: '2026-11-01T23:59:59.999Z',
} as const;

export function isCreditSaleActive(now = new Date()): boolean {
  return now.getTime() < Date.parse(CREDIT_SALE.endsAt);
}

// Stable collection identifiers; placements belong to their actual UI components.
export const PUMPKINS = [
  { id: 'ember' },
  { id: 'wick' },
  { id: 'cinder' },
  { id: 'raven' },
  { id: 'hollow' },
  { id: 'lantern' },
  { id: 'whisper' },
  { id: 'moss' },
  { id: 'bramble' },
  { id: 'thistle' },
  { id: 'moon' },
  { id: 'spectre' },
  { id: 'shadow' },
  { id: 'midnight' },
  { id: 'cobweb' },
  { id: 'ghost' },
  { id: 'crypt' },
  { id: 'spell' },
  { id: 'dusk' },
  { id: 'harvest' },
] as const;
export type PumpkinId = (typeof PUMPKINS)[number]['id'];

export interface HalloweenStatus {
  awardedCents?: number;
  bonus?: HalloweenBonusStatus;
  active: boolean;
  startsAt: string;
  endsAt: string;
  found: string[];
  total: number;
  completedAt: string | null;
  rank: number | null;
  rewardCents: number;
  bonusCents: number;
  bonusesCents: number[];
  rewardTenantName: string | null;
  leaderboard: Array<{ rank: number; username: string; completedAt: string; bonusCents: number }>;
}

export const BONUS_PUMPKINS = [
  {
    id: 'bonus-eclipse',
    name: 'Eclipse',
    clue: 'At the account menu, summon day and night three times. Begin with day.',
  },
  { id: 'bonus-almanac', name: 'Almanac', clue: 'Three moons backward, two forward, then return to today.' },
  {
    id: 'bonus-oracle',
    name: 'Oracle',
    clue: 'Ask the six questions in this order: credits, creation, company, copies, missing coins, power.',
  },
  {
    id: 'bonus-lost',
    name: 'Lost soul',
    clue: 'Where nothing is found, knock once for each letter in “trick or treat”. Spaces count too.',
  },
  {
    id: 'bonus-chronicle',
    name: 'Chronicle',
    clue: 'Look back 180 days. Follow the traffic to its peaks. Let the offline shadows disappear, then return.',
  },
  {
    id: 'bonus-echo',
    name: 'Echo',
    clue: 'At startup, hear variables answer the command three times. Variables speak first and last.',
  },
  {
    id: 'bonus-locksmith',
    name: 'Locksmith',
    clue: 'Visit SFTP, return to General, then visit again. Take the address, the gate, and the name, in that order.',
  },
  {
    id: 'bonus-clockwork',
    name: 'Clockwork',
    clue: 'Prepare a schedule called “witching hour”: minute thirteen, hour zero, day thirty-one, month ten, any weekday. Silence it. Do not create it.',
  },
  {
    id: 'bonus-vault',
    name: 'Copper vault',
    clue: 'Prepare a staking pocket. Seven, ninety, thirty, ninety, seven. Then name it for our current codename. Leave the vault unopened.',
  },
  {
    id: 'bonus-constellation',
    name: 'Constellation',
    clue: 'Among the original twenty on this page, spell our six-letter name with alphabet positions.',
  },
] as const;
export type BonusPumpkinId = (typeof BONUS_PUMPKINS)[number]['id'];
export type CollectiblePumpkinId = PumpkinId | BonusPumpkinId;
export const HALLOWEEN_BONUS_REWARD_CENTS = 40_000;
export interface HalloweenBonusStatus {
  awardedCents?: number;
  found: string[];
  unlocked: string[];
  total: number;
  rewardCents: number;
  completedAt: string | null;
  rewardTenantName: string | null;
}

export const HALLOWEEN_ROUNDS = [
  { id: 'round2', title: 'Round 2', number: 2, startsAt: '2026-10-27T13:00:00.000Z', prizeCents: 250_000 },
  { id: 'round3', title: 'Round 3 - Finale', number: 3, startsAt: '2026-10-31T13:00:00.000Z', prizeCents: 500_000 },
] as const;
export type HalloweenRoundId = (typeof HALLOWEEN_ROUNDS)[number]['id'];
export interface HalloweenRoundStatus {
  id: HalloweenRoundId;
  title: string;
  number: number;
  startsAt: string;
  endsAt: string;
  prizeCents: number;
  state: 'scheduled' | 'open' | 'ended' | 'unavailable';
  stage: number;
  total: number;
  completedAt: string | null;
  rank: number | null;
  awardedCents: number;
  clue: { title: string; text: string } | null;
  solvedKeys: string[];
  leaderboard: Array<{ rank: number; username: string; completedAt: string; awardedCents: number }>;
}
export interface HalloweenRoundsStatus {
  serverNow: string;
  rounds: HalloweenRoundStatus[];
}
