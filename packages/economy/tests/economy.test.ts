import { describe, expect, test } from 'vitest';
import {
  assertCents,
  MAX_BALANCE_CENTS,
  creditBalance,
  debitBalance,
  interestForDays,
  dailyReward,
  utcDay,
  afkAward,
  canAccrueAfk,
  economySignals,
  isUntrustedCredit,
} from '../src';

describe('exact integer money', () => {
  test.each([
    undefined,
    null,
    true,
    false,
    '100',
    {},
    [],
    NaN,
    Infinity,
    -Infinity,
    0.1,
    -1,
    MAX_BALANCE_CENTS + 1,
    Number.MAX_SAFE_INTEGER,
  ])('rejects invalid cents %s', (amount) => {
    expect(() => assertCents(amount)).toThrow(/integer.*cents/);
  });
  test.each([0, 1, MAX_BALANCE_CENTS])('accepts the valid boundary %i', (amount) => {
    expect(() => assertCents(amount)).not.toThrow();
  });
  test('a debit consumes the exact balance and cannot go below zero', () => {
    expect(debitBalance(1, 1)).toBe(0);
    expect(debitBalance(MAX_BALANCE_CENTS, MAX_BALANCE_CENTS)).toBe(0);
    expect(() => debitBalance(0, 1)).toThrow(RangeError);
    expect(() => debitBalance(1, 2)).toThrow(RangeError);
    expect(() => debitBalance(-1, 1)).toThrow(RangeError);
    expect(() => debitBalance(MAX_BALANCE_CENTS + 1, 1)).toThrow(RangeError);
    expect(() => debitBalance(100, 0)).toThrow(RangeError);
  });
  test('a credit reaches the exact cap and cannot overflow', () => {
    expect(creditBalance(0, 1)).toBe(1);
    expect(creditBalance(MAX_BALANCE_CENTS - 1, 1)).toBe(MAX_BALANCE_CENTS);
    expect(() => creditBalance(MAX_BALANCE_CENTS, 1)).toThrow(RangeError);
    expect(() => creditBalance(-1, 1)).toThrow(RangeError);
    expect(() => creditBalance(100, 0)).toThrow(RangeError);
  });
  test('transfers conserve value over a deterministic range of balances', () => {
    for (let amount = 1; amount <= 1000; amount++) {
      const sender = amount * 3;
      const recipient = 1000;
      expect(debitBalance(sender, amount) + creditBalance(recipient, amount)).toBe(sender + recipient);
    }
  });
});

describe('daily identity rewards and UTC boundaries', () => {
  const now = new Date('2026-10-19T00:00:00.000Z');
  test('first reward starts at one with no bonus', () => {
    expect(dailyReward(null, 0, now)).toEqual({
      canClaim: true,
      currentStreak: 0,
      newStreak: 1,
      baseRewardCents: 7500,
      streakBonusCents: 0,
      totalRewardCents: 7500,
    });
  });
  test('same-day and future claims cannot be replayed', () => {
    expect(dailyReward('2026-10-19', 2, now).canClaim).toBe(false);
    expect(dailyReward('2026-10-20', 2, now).canClaim).toBe(false);
    expect(dailyReward('2026-10-19', 2, now).currentStreak).toBe(2);
  });
  test('consecutive days continue the streak and gaps reset it', () => {
    expect(dailyReward('2026-10-18', 1, now)).toMatchObject({
      canClaim: true,
      currentStreak: 1,
      newStreak: 2,
      streakBonusCents: 500,
      totalRewardCents: 8000,
    });
    expect(dailyReward('2026-10-17', 9, now)).toMatchObject({ currentStreak: 0, newStreak: 1, streakBonusCents: 0 });
  });
  test.each([0, -1, 0.5, NaN, Infinity])('invalid streak %s earns no bonus', (streak) => {
    expect(dailyReward('2026-10-18', streak, now).streakBonusCents).toBe(0);
  });
  test.each([9, 10, 11, 1000])('streak %i has a bounded bonus', (streak) => {
    expect(dailyReward('2026-10-18', streak, now).streakBonusCents).toBe(Math.min(streak * 500, 5000));
  });
  test('timezone offsets and UTC midnight select the correct day', () => {
    expect(utcDay(new Date('2026-10-19T01:00:00+02:00'))).toBe('2026-10-18');
    expect(dailyReward('2026-10-18', 1, new Date('2026-10-18T23:59:59.999Z')).canClaim).toBe(false);
    expect(dailyReward('2026-10-18', 1, now).canClaim).toBe(true);
  });
});

describe('presence and accrual boundaries', () => {
  test.each([
    [0, 0],
    [1, 35],
    [3, 35],
    [4, 39],
    [12, 67],
    [13, 70],
    [14, 70],
    [100, 70],
  ])('%i active users award %i cents per user', (count, award) => {
    expect(afkAward(count)).toBe(award);
  });
  test.each([-1, 0.5, NaN, Infinity])('invalid active count %s cannot mint credits', (count) => {
    expect(afkAward(count)).toBe(0);
  });
  test('a full minute is required and expired or future presence is rejected', () => {
    expect(canAccrueAfk(0, 70_000, 59_999)).toBe(false);
    expect(canAccrueAfk(0, 70_000, 60_000)).toBe(true);
    expect(canAccrueAfk(0, 60_000, 60_000)).toBe(true);
    expect(canAccrueAfk(0, 59_999, 60_000)).toBe(false);
    expect(canAccrueAfk(60_001, 90_000, 60_000)).toBe(false);
  });
  test.each([
    [NaN, 70_000, 60_000],
    [0, Infinity, 60_000],
    [0, 70_000, NaN],
    [Infinity, 70_000, 60_000],
  ])('invalid clocks %s cannot accrue', (last, expires, now) => {
    expect(canAccrueAfk(last, expires, now)).toBe(false);
  });
});

describe('review signals and explicit provenance', () => {
  test('thresholds create evidence without treating display text as authority', () => {
    expect(economySignals(500_000, 7)).toEqual([]);
    expect(economySignals(500_001, 7)).toEqual(['rapid_reward_inflow']);
    expect(economySignals(0, 8)).toEqual(['many_transfer_sources']);
    expect(economySignals(500_001, 9)).toEqual(['rapid_reward_inflow', 'many_transfer_sources']);
  });
  test.each(['daily_reward', 'referral_reward', 'afk_reward'])('counts earned source %s', (source) => {
    expect(isUntrustedCredit(source)).toBe(true);
  });
  test.each(['management', 'purchase', 'unknown', 'Credits purchase', '', 'transfer'])(
    'excludes source %s',
    (source) => {
      expect(isUntrustedCredit(source)).toBe(false);
    },
  );
});

describe('exact interest arithmetic', () => {
  test.each([
    [4100, 10, 30, 123],
    [410, 100, 30, 123],
    [205, 200, 30, 123],
    [30, 300, 30, 27],
    [0, 300, 1, 0],
    [1, 1, 1, 0],
    [10000, 1, 1, 1],
    [MAX_BALANCE_CENTS, 300, 1, 60000000],
  ])(
    'pays the exact whole-cent result for %i cents at %i basis points for %i days',
    (principal, bps, days, expected) => {
      expect(interestForDays(principal, bps, days)).toBe(expected);
    },
  );
  test.each([0, -1, 0.5, 301, NaN, Infinity])('rejects invalid rate %s', (bps) => {
    expect(() => interestForDays(10000, bps, 1)).toThrow('Invalid interest rate');
  });
  test.each([0, -1, 0.5, NaN, Infinity])('rejects invalid duration %s', (days) => {
    expect(() => interestForDays(10000, 10, days)).toThrow('Invalid interest period');
  });
  test('rejects invalid principals and interest beyond the SQL integer cap', () => {
    expect(() => interestForDays(-1, 10, 1)).toThrow(/integer.*cents/);
    expect(() => interestForDays(MAX_BALANCE_CENTS, 300, 100)).toThrow(/integer.*cents/);
  });
});
