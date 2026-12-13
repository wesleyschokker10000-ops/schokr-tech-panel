import { createHmac, timingSafeEqual } from 'node:crypto';
import { HALLOWEEN_2026, PUMPKINS } from '@heliactyl/types/halloween';
import type { HeliaDBClient } from '../../db';
import { changeWalletBalance, WalletError } from '../wallet/service';

export const halloweenActive = (now = new Date()) =>
  now.getTime() >= Date.parse(HALLOWEEN_2026.startsAt) && now.getTime() < Date.parse(HALLOWEEN_2026.endsAt);

export function pumpkinTicket(secret: string, userId: string, pumpkinId: string, expires: number) {
  return createHmac('sha256', secret)
    .update(JSON.stringify(['halloween-2026', userId, pumpkinId, expires]))
    .digest('hex');
}

export function validPumpkinTicket(
  secret: string,
  userId: string,
  pumpkinId: string,
  expires: number,
  ticket: string,
  now = Date.now(),
) {
  if (!Number.isSafeInteger(expires) || expires < now || expires > now + 10 * 60_000 || !/^[a-f0-9]{64}$/.test(ticket))
    return false;
  return timingSafeEqual(
    Buffer.from(ticket, 'hex'),
    Buffer.from(pumpkinTicket(secret, userId, pumpkinId, expires), 'hex'),
  );
}

export async function claimPumpkin(
  client: HeliaDBClient,
  userId: string,
  discordId: string,
  pumpkinId: string,
  now = new Date(),
) {
  if (!halloweenActive(now)) throw new WalletError('The Halloween hunt is not active.', 409);
  if (!PUMPKINS.some((p) => p.id === pumpkinId)) throw new WalletError('Unknown pumpkin.');
  const identityKey = `halloween-2026:discord:${discordId}`;
  return client.begin(async (handle) => {
    const tx = handle as HeliaDBClient;
    // Serialize completion ranks and bonuses across processes and database adapters.
    await tx`UPDATE halloween_state SET revision=revision+1 WHERE id=${HALLOWEEN_2026.id}`;
    const [state] = await tx`SELECT id FROM halloween_state WHERE id=${HALLOWEEN_2026.id}`;
    if (!state) throw new WalletError('The Halloween hunt is not ready.', 409);
    const [user] = await tx`SELECT discordId,banned,economyLocked FROM users WHERE id=${userId}`;
    if (!user || user.banned || user.economyLocked || user.discordId !== discordId)
      throw new WalletError('Account is not eligible for event rewards.', 403);
    const [existing] = await tx`SELECT * FROM halloween_players WHERE identityKey=${identityKey} OR userId=${userId}`;
    if (existing && (existing.userId !== userId || existing.identityKey !== identityKey))
      throw new WalletError('This Discord identity or account already participates in the hunt.', 409);
    if (!existing)
      await tx`INSERT INTO halloween_players ${tx([{ identityKey, userId, rewardCents: 0, bonusCents: 0 }])}`;
    const id = `${identityKey}:${pumpkinId}`;
    const [claimed] = await tx`SELECT id FROM halloween_pumpkins WHERE id=${id}`;
    if (!claimed)
      await tx`INSERT INTO halloween_pumpkins ${tx([{ id, identityKey, pumpkinId, createdAt: now.toISOString() }])}`;
    const [{ count }] = await tx`SELECT COUNT(*) AS count FROM halloween_pumpkins WHERE identityKey=${identityKey}`;
    if (Number(count) !== PUMPKINS.length || existing?.completedAt)
      return { found: Number(count), completed: !!existing?.completedAt, awardedCents: 0 };
    const [team] = await tx`SELECT id FROM tenants WHERE ownerUserId=${userId} ORDER BY createdAt,id LIMIT 1`;
    if (!team) throw new WalletError('Create a personal team before collecting your final pumpkin.', 409);
    const [priorReward] =
      await tx`SELECT claimKey FROM reward_claims WHERE claimKey=${identityKey} OR (userId=${userId} AND rewardType='halloween_2026')`;
    if (priorReward) throw new WalletError('This event reward has already been claimed.', 409);
    const [{ count: finished }] = await tx`SELECT COUNT(*) AS count FROM halloween_players WHERE rank IS NOT NULL`;
    const rank = Number(finished) + 1;
    const bonusCents = HALLOWEEN_2026.bonusesCents[rank - 1] ?? 0;
    const amountCents = HALLOWEEN_2026.rewardCents + bonusCents;
    const reward = await changeWalletBalance(tx, {
      tenantId: String(team.id),
      amountCents,
      source: 'halloween_reward',
      operationId: identityKey,
      description: `Halloween 2026: all 20 pumpkins found. Rank #${rank}${bonusCents ? `, including ${bonusCents / 100} bonus credits` : ''}.`,
    });
    await tx`INSERT INTO reward_claims ${tx([{ claimKey: identityKey, identityKey, rewardType: 'halloween_2026', period: '2026', userId, tenantId: String(team.id), amountCents, streak: 0, createdAt: now.toISOString() }])}`;
    await tx`UPDATE halloween_players SET completedAt=${now.toISOString()}, rank=${rank}, rewardCents=${HALLOWEEN_2026.rewardCents}, bonusCents=${bonusCents}, rewardTenantId=${String(team.id)} WHERE identityKey=${identityKey}`;
    return {
      found: Number(count),
      completed: true,
      rank,
      awardedCents: amountCents,
      tenantId: String(team.id),
      balanceCents: reward.balanceCents,
    };
  });
}
