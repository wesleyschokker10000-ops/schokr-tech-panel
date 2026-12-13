import { BONUS_PUMPKINS, HALLOWEEN_2026, HALLOWEEN_BONUS_REWARD_CENTS } from '@heliactyl/types/halloween';
import type { BonusPumpkinId } from '@heliactyl/types/halloween';
import type { HeliaDBClient } from '../../db';
import { changeWalletBalance, WalletError } from '../wallet/service';
import { halloweenActive } from './halloween';

// Only the server advances rituals or unlocks encounters. A claim never trusts client completion flags.
export const BONUS_RITUALS: Record<BonusPumpkinId, readonly string[]> = {
  'bonus-eclipse': ['light', 'dark', 'light', 'dark', 'light', 'dark'],
  'bonus-almanac': ['previous', 'previous', 'previous', 'next', 'next', 'today'],
  'bonus-oracle': ['2', '0', '4', '3', '5', '1'],
  'bonus-lost': Array.from({ length: 'trick or treat'.length }, () => 'knock'),
  'bonus-chronicle': ['range:4320', 'metric:network', 'statistic:peak', 'offline:false', 'offline:true'],
  'bonus-echo': ['variables', 'startup', 'variables', 'startup', 'variables'],
  'bonus-locksmith': ['tab:sftp', 'tab:general', 'tab:sftp', 'copy:host', 'copy:port', 'copy:username'],
  'bonus-clockwork': ['name', 'minute', 'hour', 'dayOfMonth', 'month', 'silent'],
  'bonus-vault': ['days:7', 'days:90', 'days:30', 'days:90', 'days:7', 'seal'],
  'bonus-constellation': ['1', '12', '20', '1', '18', '5'],
};

export const isBonusPumpkin = (id: string): id is BonusPumpkinId => BONUS_PUMPKINS.some((p) => p.id === id);

async function participant(tx: HeliaDBClient, userId: string, discordId: string) {
  // Share the main hunt's lock and identity registration, including its anti-account-recycling protections.
  await tx`UPDATE halloween_state SET revision=revision+1 WHERE id=${HALLOWEEN_2026.id}`;
  const [state] = await tx`SELECT id FROM halloween_state WHERE id=${HALLOWEEN_2026.id}`;
  if (!state) throw new WalletError('The Halloween hunt is not ready.', 409);
  const [user] = await tx`SELECT discordId,banned,economyLocked FROM users WHERE id=${userId}`;
  if (!user || user.banned || user.economyLocked || user.discordId !== discordId)
    throw new WalletError('Account is not eligible for event rewards.', 403);
  const identityKey = `halloween-2026:discord:${discordId}`;
  const [existing] =
    await tx`SELECT identityKey,userId FROM halloween_players WHERE identityKey=${identityKey} OR userId=${userId}`;
  if (existing && (existing.userId !== userId || existing.identityKey !== identityKey))
    throw new WalletError('This Discord identity or account already participates in the hunt.', 409);
  if (!existing)
    await tx`INSERT INTO halloween_players ${tx([{ identityKey, userId, rewardCents: 0, bonusCents: 0 }])}`;
  return identityKey;
}

export async function advanceBonusRitual(
  client: HeliaDBClient,
  userId: string,
  discordId: string,
  id: string,
  action: string,
  now = new Date(),
) {
  if (!halloweenActive(now)) throw new WalletError('The Halloween hunt is not active.', 409);
  if (!isBonusPumpkin(id)) throw new WalletError('Unknown bonus pumpkin.');
  const sequence = BONUS_RITUALS[id];
  // Unexpected actions reset an unfinished sequence. Unlocked pumpkins stay unlocked for the event.
  return client.begin(async (handle) => {
    const tx = handle as HeliaDBClient;
    const identityKey = await participant(tx, userId, discordId);
    const rowId = `${identityKey}:${id}`;
    const [row] = await tx`SELECT * FROM halloween_bonus_progress WHERE id=${rowId}`;
    if (row?.unlockedAt) return { unlocked: true };
    const fresh = row && now.getTime() - Date.parse(String(row.updatedAt)) <= 15 * 60_000;
    const current = fresh ? Number(row.step) : 0;
    const step = action === sequence[current] ? current + 1 : action === sequence[0] ? 1 : 0;
    const unlockedAt = step === sequence.length ? now.toISOString() : null;
    if (row)
      await tx`UPDATE halloween_bonus_progress SET step=${step}, updatedAt=${now.toISOString()}, unlockedAt=${unlockedAt} WHERE id=${rowId}`;
    else
      await tx`INSERT INTO halloween_bonus_progress ${tx([{ id: rowId, identityKey, pumpkinId: id, step, updatedAt: now.toISOString(), unlockedAt }])}`;
    return { unlocked: !!unlockedAt };
  });
}

export async function claimBonusPumpkin(
  client: HeliaDBClient,
  userId: string,
  discordId: string,
  pumpkinId: string,
  now = new Date(),
) {
  if (!halloweenActive(now)) throw new WalletError('The Halloween hunt is not active.', 409);
  if (!isBonusPumpkin(pumpkinId)) throw new WalletError('Unknown bonus pumpkin.');
  return client.begin(async (handle) => {
    const tx = handle as HeliaDBClient;
    const identityKey = await participant(tx, userId, discordId);
    const id = `${identityKey}:${pumpkinId}`;
    const [row] = await tx`SELECT unlockedAt,collectedAt FROM halloween_bonus_progress WHERE id=${id}`;
    if (!row?.unlockedAt) throw new WalletError('Solve this pumpkin’s ritual before collecting it.', 409);
    if (!row.collectedAt) await tx`UPDATE halloween_bonus_progress SET collectedAt=${now.toISOString()} WHERE id=${id}`;
    const [{ count }] =
      await tx`SELECT COUNT(*) AS count FROM halloween_bonus_progress WHERE identityKey=${identityKey} AND collectedAt IS NOT NULL`;
    const claimKey = `${identityKey}:bonus`;
    const [prior] =
      await tx`SELECT claimKey FROM reward_claims WHERE claimKey=${claimKey} OR (userId=${userId} AND rewardType='halloween_2026_bonus')`;
    if (Number(count) !== BONUS_PUMPKINS.length || prior)
      return { collection: 'bonus' as const, found: Number(count), completed: !!prior, awardedCents: 0 };
    const [team] = await tx`SELECT id FROM tenants WHERE ownerUserId=${userId} ORDER BY createdAt,id LIMIT 1`;
    if (!team) throw new WalletError('Create a personal team before collecting your final bonus pumpkin.', 409);
    const reward = await changeWalletBalance(tx, {
      tenantId: String(team.id),
      amountCents: HALLOWEEN_BONUS_REWARD_CENTS,
      source: 'halloween_bonus_reward',
      operationId: claimKey,
      description: 'Halloween 2026: all 10 optional ritual pumpkins found.',
    });
    await tx`INSERT INTO reward_claims ${tx([{ claimKey, identityKey, rewardType: 'halloween_2026_bonus', period: '2026', userId, tenantId: String(team.id), amountCents: HALLOWEEN_BONUS_REWARD_CENTS, streak: 0, createdAt: now.toISOString() }])}`;
    return {
      collection: 'bonus' as const,
      found: Number(count),
      completed: true,
      awardedCents: HALLOWEEN_BONUS_REWARD_CENTS,
      tenantId: String(team.id),
      balanceCents: reward.balanceCents,
    };
  });
}
