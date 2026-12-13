import { BONUS_PUMPKINS, HALLOWEEN_2026, HALLOWEEN_BONUS_REWARD_CENTS, PUMPKINS } from '@heliactyl/types/halloween';
import { createAuditService } from '../audit';
import type { HeliaDB } from '../../db';
import { changeWalletBalance, WalletError } from '../wallet/service';
import { BONUS_RITUALS } from './halloween-bonus';

export interface CompleteHalloweenInput {
  hunt: 'main' | 'bonus' | 'both';
  awardCredits: boolean;
  reason: string;
}
/** Staff completion is independent of competitive ranks and can settle an unpaid completion later. */
export async function completeHalloween(
  db: Pick<HeliaDB, 'client' | 'adapter'>,
  actorId: string,
  userId: string,
  input: CompleteHalloweenInput,
  now = new Date(),
) {
  return db.client.begin(async (handle) => {
    const tx = handle as HeliaDB['client'];
    await tx`UPDATE halloween_state SET revision=revision+1 WHERE id=${HALLOWEEN_2026.id}`;
    if (!(await tx`SELECT id FROM halloween_state WHERE id=${HALLOWEEN_2026.id}`).length)
      throw new WalletError('The Halloween event is not ready.', 409);
    const [user] = await tx`SELECT discordId,banned,economyLocked FROM users WHERE id=${userId}`;
    if (!user) throw new WalletError('User not found.', 404);
    if (!user.discordId) throw new WalletError('The user must have a linked Discord identity.', 409);
    if (input.awardCredits && (user.banned || user.economyLocked))
      throw new WalletError('Credits cannot be awarded while this account is restricted.', 403);
    const identityKey = `halloween-2026:discord:${user.discordId}`;
    const [player] = await tx`SELECT * FROM halloween_players WHERE userId=${userId} OR identityKey=${identityKey}`;
    if (player && (player.userId !== userId || player.identityKey !== identityKey))
      throw new WalletError('This account or Discord identity already participates under another identity.', 409);
    const [team] = await tx`SELECT id FROM tenants WHERE ownerUserId=${userId} ORDER BY createdAt,id LIMIT 1`;
    if (!team) throw new WalletError('The user needs a personal team before completion can be recorded.', 409);
    if (!player)
      await tx`INSERT INTO halloween_players ${tx([{ identityKey, userId, rewardCents: 0, bonusCents: 0 }])}`;
    const at = now.toISOString();
    let awardedCents = 0;
    let balanceCents: number | undefined;
    const changes: Array<{ hunt: string; wasComplete: boolean; awardedCents: number }> = [];
    for (const hunt of input.hunt === 'both' ? ['main', 'bonus'] : [input.hunt]) {
      const main = hunt === 'main';
      const claimKey = main ? identityKey : `${identityKey}:bonus`;
      const rewardType = main ? 'halloween_2026' : 'halloween_2026_bonus';
      const [prior] =
        await tx`SELECT * FROM reward_claims WHERE claimKey=${claimKey} OR (userId=${userId} AND rewardType=${rewardType})`;
      if (prior && prior.identityKey !== identityKey)
        throw new WalletError('This event reward belongs to another collection identity.', 409);
      const wasComplete = main ? !!player?.completedAt : !!prior;
      const pay = input.awardCredits && (!prior || Number(prior.amountCents) === 0);
      const amountCents = pay ? (main ? HALLOWEEN_2026.rewardCents : HALLOWEEN_BONUS_REWARD_CENTS) : 0;
      if (wasComplete && !pay) continue;
      if (main) {
        const existing = await tx`SELECT pumpkinId FROM halloween_pumpkins WHERE identityKey=${identityKey}`;
        const found = new Set(existing.map((r: { pumpkinId: string }) => r.pumpkinId));
        for (const pumpkin of PUMPKINS)
          if (!found.has(pumpkin.id))
            await tx`INSERT INTO halloween_pumpkins ${tx([{ id: `${identityKey}:${pumpkin.id}`, identityKey, pumpkinId: pumpkin.id, createdAt: at }])}`;
        if (!player?.completedAt)
          await tx`UPDATE halloween_players SET completedAt=${at},rank=NULL,rewardCents=0,bonusCents=0 WHERE identityKey=${identityKey}`;
      } else {
        const rows =
          await tx`SELECT pumpkinId,unlockedAt,collectedAt FROM halloween_bonus_progress WHERE identityKey=${identityKey}`;
        const existing = new Map<string, { unlockedAt: string | null; collectedAt: string | null }>(
          rows.map((r: { pumpkinId: string; unlockedAt: string | null; collectedAt: string | null }) => [
            r.pumpkinId,
            r,
          ]),
        );
        for (const p of BONUS_PUMPKINS) {
          const rowId = `${identityKey}:${p.id}`,
            old = existing.get(p.id);
          if (old) {
            if (!old.collectedAt)
              await tx`UPDATE halloween_bonus_progress SET step=${BONUS_RITUALS[p.id].length},unlockedAt=${old.unlockedAt ?? at},collectedAt=${at},updatedAt=${at} WHERE id=${rowId}`;
          } else
            await tx`INSERT INTO halloween_bonus_progress ${tx([{ id: rowId, identityKey, pumpkinId: p.id, step: BONUS_RITUALS[p.id].length, unlockedAt: at, collectedAt: at, updatedAt: at }])}`;
        }
      }
      if (amountCents) {
        const reward = await changeWalletBalance(tx, {
          tenantId: String(team.id),
          amountCents,
          source: main ? 'halloween_reward' : 'halloween_bonus_reward',
          operationId: claimKey,
          description: `Halloween 2026: staff completed the ${main ? 'original' : 'bonus'} hunt. ${input.reason}`,
        });
        balanceCents = reward.balanceCents;
        awardedCents += amountCents;
        if (main)
          await tx`UPDATE halloween_players SET rewardCents=${amountCents},rewardTenantId=${String(team.id)} WHERE identityKey=${identityKey}`;
      }
      // A zero-credit claim records completion and prevents automatic payout on a later click.
      if (prior) {
        if (amountCents)
          await tx`UPDATE reward_claims SET amountCents=${amountCents},tenantId=${String(team.id)} WHERE claimKey=${prior.claimKey}`;
      } else
        await tx`INSERT INTO reward_claims ${tx([{ claimKey, identityKey, rewardType, period: '2026', userId, tenantId: String(team.id), amountCents, streak: 0, createdAt: at }])}`;
      changes.push({ hunt, wasComplete, awardedCents: amountCents });
    }
    if (changes.length)
      await createAuditService({ client: tx }, db.adapter).log(actorId, 'account:update', 'user', {
        tenantId: String(team.id),
        metadata: {
          admin: true,
          operation: 'halloween.complete',
          targetUserId: userId,
          identityKey,
          reason: input.reason,
          awardCredits: input.awardCredits,
          changes,
          awardedCents,
        },
      });
    return {
      ok: true,
      awardedCents,
      tenantId: String(team.id),
      balanceCents,
      mainCompleted: input.hunt !== 'bonus',
      discordId: String(user.discordId),
    };
  });
}
