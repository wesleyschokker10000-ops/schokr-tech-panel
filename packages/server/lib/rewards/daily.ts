import { requireFeature } from '../features';
import { dailyReward, utcDay } from '@heliactyl/economy';
import type { HeliaDBClient } from '../../db';
import { changeWalletBalance, WalletError } from '../wallet/service';

/** Use the verified external identity when available, so team/account churn cannot reset claims. */
export async function rewardIdentity(client: HeliaDBClient, userId: string): Promise<string> {
  const [user] = await client`SELECT discordId, banned, economyLocked FROM users WHERE id = ${userId}`;
  if (!user || user.banned || user.economyLocked) throw new WalletError('Account is not eligible for rewards', 403);
  return user.discordId ? `discord:${String(user.discordId)}` : `user:${userId}`;
}

/** Read durable identity history, retaining streaks from deployments before identity claims existed. */
export async function dailyStatus(client: HeliaDBClient, userId: string, now = new Date()) {
  const identityKey = await rewardIdentity(client, userId);
  const [claim] = await client`SELECT period, streak, createdAt FROM reward_claims
    WHERE (identityKey = ${identityKey} OR userId = ${userId}) AND rewardType = 'daily' ORDER BY period DESC LIMIT 1`;
  const [legacy] = await client`SELECT lastDailyRewardClaimISO, currentStreak, lastStreakUpdateISO FROM tenants
    WHERE ownerUserId = ${userId} AND (lastStreakUpdateISO IS NOT NULL OR lastDailyRewardClaimISO IS NOT NULL) ORDER BY lastStreakUpdateISO DESC LIMIT 1`;
  const lastClaimAt = claim?.createdAt ?? legacy?.lastDailyRewardClaimISO ?? null;
  const lastDay = claim?.period ?? (legacy?.lastStreakUpdateISO ? utcDay(new Date(legacy.lastStreakUpdateISO)) : null);
  const reward = dailyReward(lastDay, Number(claim?.streak ?? legacy?.currentStreak ?? 0), now);
  if (lastClaimAt && utcDay(new Date(lastClaimAt)) >= utcDay(now)) reward.canClaim = false;
  return { ...reward, identityKey, lastClaimISO: lastClaimAt ? new Date(lastClaimAt).toISOString() : null };
}

/** Claim and credit once per identity per UTC day, atomically with history. */
export async function claimDailyReward(client: HeliaDBClient, userId: string, tenantId: string, now = new Date()) {
  return client.begin(async (handle) => {
    const tx = handle as HeliaDBClient;
    await requireFeature(tx, 'dailyRewards');
    await tx`UPDATE users SET updatedAt = updatedAt WHERE id = ${userId}`;
    const [tenant] = await tx`SELECT ownerUserId FROM tenants WHERE id = ${tenantId}`;
    if (!tenant || tenant.ownerUserId !== userId)
      throw new WalletError('Only the team owner can claim its daily reward', 403);
    const state = await dailyStatus(tx, userId, now);
    if (!state.canClaim) throw new WalletError('Already claimed today');
    const period = utcDay(now);
    await tx`INSERT INTO reward_claims ${tx([
      {
        claimKey: `daily:${state.identityKey}:${period}`,
        identityKey: state.identityKey,
        rewardType: 'daily',
        period,
        userId,
        tenantId,
        amountCents: state.totalRewardCents,
        streak: state.newStreak,
        createdAt: now.toISOString(),
      },
    ])}`;
    const result = await changeWalletBalance(tx, {
      tenantId,
      amountCents: state.baseRewardCents,
      source: 'daily_reward',
      description: 'Daily reward',
    });
    let balanceCents = result.balanceCents;
    if (state.streakBonusCents > 0) {
      balanceCents = (
        await changeWalletBalance(tx, {
          tenantId,
          amountCents: state.streakBonusCents,
          source: 'daily_reward',
          description: `Streak bonus (${state.currentStreak} days)`,
        })
      ).balanceCents;
    }
    await tx`UPDATE tenants SET lastDailyRewardClaimISO = ${now.toISOString()}, currentStreak = ${state.newStreak},
        lastStreakUpdateISO = ${period + 'T00:00:00.000Z'} WHERE id = ${tenantId}`;
    return {
      ok: true,
      balanceCents,
      baseRewardCents: state.baseRewardCents,
      streakBonusCents: state.streakBonusCents,
      totalRewardCents: state.totalRewardCents,
      newStreak: state.newStreak,
    };
  });
}
