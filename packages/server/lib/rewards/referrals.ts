import { featurePause } from '../features';
import { randomUUID } from 'node:crypto';
import type { HeliaDBClient } from '../../db';
import { changeWalletBalance } from '../wallet/service';
import { REFERRAL_MAX_PER_24H, REFERRAL_NEW_USER_CENTS, REFERRAL_REFERRER_CENTS } from './constants';

/** Called after both Discord guild memberships have been verified; eligibility is rechecked under locks. */
export async function awardReferral(
  client: HeliaDBClient,
  userId: string,
  referrerId: string,
  discordId: string,
  now = new Date(),
) {
  if (userId === referrerId) return null;
  return client.begin(async (handle) => {
    const tx = handle as HeliaDBClient;
    for (const id of [userId, referrerId].toSorted()) await tx`UPDATE users SET updatedAt = updatedAt WHERE id = ${id}`;
    const [referrer] = await tx`SELECT banned, economyLocked, discordId FROM users WHERE id = ${referrerId}`;
    const [claimant] =
      await tx`SELECT banned, economyLocked, discordId, referredByUserId, createdAt FROM users WHERE id = ${userId}`;
    if (
      !referrer ||
      !claimant ||
      referrer.banned ||
      referrer.economyLocked ||
      claimant.banned ||
      claimant.economyLocked
    )
      return null;
    if (
      !referrer.discordId ||
      claimant.discordId !== discordId ||
      referrer.discordId === discordId ||
      claimant.referredByUserId !== referrerId
    )
      return null;
    const age = now.getTime() - new Date(claimant.createdAt).getTime();
    if (!Number.isFinite(age) || age < 0 || age > 48 * 60 * 60 * 1000) return null;
    if (await featurePause(tx, 'referrals')) return null;
    const [review] = await tx`SELECT decision FROM referral_reviews WHERE userId=${userId}`;
    if (review?.decision === 'rejected') return null;
    const [already] = await tx`SELECT id FROM referrals WHERE referredUserId = ${userId}`;
    const [claimed] = await tx`SELECT discordId FROM referral_discord_claims WHERE discordId = ${discordId}`;
    if (already || claimed) return null;
    const since = new Date(now.getTime() - 86_400_000).toISOString();
    const identityKey = `discord:${referrer.discordId}`;
    // Durable claims survive account churn; the legacy count covers existing deployments.
    const [durable] =
      await tx`SELECT COUNT(*) AS count FROM reward_claims WHERE identityKey = ${identityKey} AND rewardType = 'referral_referrer' AND createdAt >= ${since}`;
    const [legacy] =
      await tx`SELECT COUNT(*) AS count FROM referrals WHERE referrerUserId = ${referrerId} AND createdAt >= ${since}`;
    if (Math.max(Number(durable.count), Number(legacy.count)) >= REFERRAL_MAX_PER_24H) return null;
    const [userTenant] = await tx`SELECT id FROM tenants WHERE ownerUserId = ${userId} ORDER BY createdAt, id LIMIT 1`;
    const [referrerTenant] =
      await tx`SELECT id FROM tenants WHERE ownerUserId = ${referrerId} ORDER BY createdAt, id LIMIT 1`;
    if (!userTenant || !referrerTenant) return null;
    const stamp = now.toISOString();
    await tx`INSERT INTO referral_discord_claims ${tx([{ discordId, createdAt: stamp }])}`;
    await tx`INSERT INTO referrals ${tx([
      {
        id: randomUUID(),
        createdAt: stamp,
        referrerUserId: referrerId,
        referredUserId: userId,
        referrerTenantId: referrerTenant.id,
        referredTenantId: userTenant.id,
        referrerCreditsCents: REFERRAL_REFERRER_CENTS,
        referredCreditsCents: REFERRAL_NEW_USER_CENTS,
      },
    ])}`;
    await tx`INSERT INTO reward_claims ${tx([
      {
        claimKey: `referral:${discordId}`,
        identityKey,
        rewardType: 'referral_referrer',
        period: discordId,
        userId: referrerId,
        tenantId: referrerTenant.id,
        amountCents: REFERRAL_REFERRER_CENTS,
        streak: 0,
        createdAt: stamp,
      },
    ])}`;
    await changeWalletBalance(tx, {
      tenantId: String(userTenant.id),
      amountCents: REFERRAL_NEW_USER_CENTS,
      source: 'referral_reward',
      description: 'Referral signup bonus',
      operationId: `referral:new:${discordId}`,
    });
    await changeWalletBalance(tx, {
      tenantId: String(referrerTenant.id),
      amountCents: REFERRAL_REFERRER_CENTS,
      source: 'referral_reward',
      description: 'Referral bonus',
      operationId: `referral:referrer:${discordId}`,
    });
    return { userTenantId: String(userTenant.id), referrerTenantId: String(referrerTenant.id) };
  });
}
