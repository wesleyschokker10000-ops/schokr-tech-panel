import { readFile } from 'node:fs/promises';
import { timingSafeEqual, createHash } from 'node:crypto';
import { z } from 'zod';
import { HALLOWEEN_2026, HALLOWEEN_ROUNDS } from '@heliactyl/types/halloween';
import type { HalloweenRoundId, HalloweenRoundsStatus, HalloweenRoundStatus } from '@heliactyl/types/halloween';
import type { HeliaDBClient } from '../../db';
import { changeWalletBalance, WalletError } from '../wallet/service';

const stageSchema = z
  .object({
    title: z.string().min(1).max(120),
    text: z.string().min(1).max(12000),
    answer: z.string().regex(/^[A-Z0-9]{6,64}$/),
  })
  .strict();
const materialSchema = z
  .object({ round2: z.array(stageSchema).length(10), round3: z.array(stageSchema).length(10) })
  .strict();
export type RoundMaterial = z.infer<typeof materialSchema>;
let cachedMaterial: Promise<RoundMaterial | null> | undefined;
/** Unreleased puzzle material is an operator-owned private file, never a frontend or Git asset. */
export function loadRoundMaterial(): Promise<RoundMaterial | null> {
  if (!cachedMaterial)
    cachedMaterial = (async () => {
      const path = process.env.HALLOWEEN_ROUNDS_FILE;
      if (!path) return null;
      try {
        return materialSchema.parse(JSON.parse(await readFile(path, 'utf8')));
      } catch {
        console.error('[Halloween] Private round material could not be loaded.');
        return null;
      }
    })();
  return cachedMaterial;
}
export function roundDefinition(id: string) {
  const definition = HALLOWEEN_ROUNDS.find((r) => r.id === id);
  if (!definition) throw new WalletError('Unknown Halloween round.');
  return definition;
}
export function roundOpen(id: string, now = new Date()) {
  const definition = roundDefinition(id);
  return now.getTime() >= Date.parse(definition.startsAt) && now.getTime() < Date.parse(HALLOWEEN_2026.endsAt);
}
export async function roundStatus(
  client: HeliaDBClient,
  userId: string,
  material: RoundMaterial | null,
  now = new Date(),
): Promise<HalloweenRoundsStatus> {
  const players = await client`SELECT * FROM halloween_round_players WHERE userId=${userId}`;
  const rounds = await Promise.all(
    HALLOWEEN_ROUNDS.map(async (definition): Promise<HalloweenRoundStatus> => {
      const player = players.find((r: { roundId: string }) => r.roundId === definition.id);
      const stage = Math.min(10, Number(player?.stage ?? 0));
      const scheduled = now.getTime() < Date.parse(definition.startsAt);
      const ended = now.getTime() >= Date.parse(HALLOWEEN_2026.endsAt);
      const rows =
        await client`SELECT p.rank,p.completedAt,p.awardedCents,u.username,u.isPrivate,u.banned FROM halloween_round_players p LEFT JOIN users u ON u.id=p.userId WHERE p.roundId=${definition.id} AND p.rank IS NOT NULL ORDER BY p.rank LIMIT 25`;
      return {
        ...definition,
        endsAt: HALLOWEEN_2026.endsAt,
        state: scheduled ? 'scheduled' : ended ? 'ended' : material ? 'open' : 'unavailable',
        stage,
        total: 10,
        completedAt: player?.completedAt ?? null,
        rank: player?.rank == null ? null : Number(player.rank),
        awardedCents: Number(player?.awardedCents ?? 0),
        clue:
          !scheduled && !ended && material && stage < 10
            ? { title: material[definition.id][stage].title, text: material[definition.id][stage].text }
            : null,
        solvedKeys: !scheduled && material ? material[definition.id].slice(0, stage).map((r) => r.answer) : [],
        leaderboard: rows.map(
          (r: {
            rank: number;
            completedAt: string;
            awardedCents: number;
            username: string | null;
            isPrivate: boolean | number;
            banned: boolean | number;
          }) => ({
            rank: Number(r.rank),
            completedAt: String(r.completedAt),
            awardedCents: Number(r.awardedCents),
            username: r.isPrivate || r.banned || !r.username ? 'Private participant' : String(r.username),
          }),
        ),
      };
    }),
  );
  return { serverNow: now.toISOString(), rounds };
}
export async function submitRoundAnswer(
  client: HeliaDBClient,
  userId: string,
  discordId: string,
  roundId: HalloweenRoundId,
  expectedStage: number,
  answer: string,
  material: RoundMaterial,
  now = new Date(),
) {
  const definition = roundDefinition(roundId);
  if (!roundOpen(roundId, now)) throw new WalletError('This round is not open.', 409);
  return client.begin(async (handle) => {
    const tx = handle as HeliaDBClient;
    await tx`UPDATE halloween_state SET revision=revision+1 WHERE id=${HALLOWEEN_2026.id}`;
    if (!(await tx`SELECT id FROM halloween_state WHERE id=${HALLOWEEN_2026.id}`).length)
      throw new WalletError('The event is not ready.', 409);
    const [user] = await tx`SELECT discordId,banned,economyLocked FROM users WHERE id=${userId}`;
    if (!user || user.banned || user.economyLocked || user.discordId !== discordId)
      throw new WalletError('This account is not eligible.', 403);
    const identityKey = `halloween-2026:discord:${discordId}`;
    // Match the retained identity across every hunt, including accounts deleted and recreated.
    const identities =
      await tx`SELECT userId,identityKey FROM halloween_players WHERE userId=${userId} OR identityKey=${identityKey}`;
    const allRounds =
      await tx`SELECT userId,identityKey FROM halloween_round_players WHERE userId=${userId} OR identityKey=${identityKey}`;
    if (
      [...identities, ...allRounds].some(
        (r: { userId: string; identityKey: string }) => r.userId !== userId || r.identityKey !== identityKey,
      )
    )
      throw new WalletError('This account or Discord identity already participates under another identity.', 409);
    const id = `${roundId}:${identityKey}`;
    const [player] = await tx`SELECT * FROM halloween_round_players WHERE id=${id}`;
    if (player?.completedAt)
      return { correct: true, completed: true, stage: 10, rank: Number(player.rank), awardedCents: 0 };
    const stage = Number(player?.stage ?? 0);
    if (expectedStage !== stage)
      throw new WalletError('Your progress changed. Refresh this round before submitting again.', 409);
    const normalized = answer.toUpperCase().replace(/[\s-]/g, '');
    const digest = (value: string) => createHash('sha256').update(value).digest();
    if (!timingSafeEqual(digest(normalized), digest(material[roundId][stage].answer)))
      return { correct: false, completed: false, stage, awardedCents: 0 };
    if (!identities.length)
      await tx`INSERT INTO halloween_players ${tx([{ identityKey, userId, rewardCents: 0, bonusCents: 0 }])}`;
    const next = stage + 1;
    let rank: number | null = null,
      awardedCents = 0,
      tenantId: string | null = null,
      balanceCents: number | undefined;
    if (next === 10) {
      const [team] = await tx`SELECT id FROM tenants WHERE ownerUserId=${userId} ORDER BY createdAt,id LIMIT 1`;
      if (!team) throw new WalletError('Create a personal team before finishing this round.', 409);
      tenantId = String(team.id);
      const [{ count }] =
        await tx`SELECT COUNT(*) AS count FROM halloween_round_players WHERE roundId=${roundId} AND completedAt IS NOT NULL`;
      rank = Number(count) + 1;
      awardedCents = rank === 1 ? definition.prizeCents : 0;
      const claimKey = `${roundId}:${identityKey}`;
      if (
        (
          await tx`SELECT claimKey FROM reward_claims WHERE claimKey=${claimKey} OR (userId=${userId} AND rewardType=${'halloween_2026_' + roundId})`
        ).length
      )
        throw new WalletError('This round reward has already been claimed.', 409);
      if (awardedCents) {
        const paid = await changeWalletBalance(tx, {
          tenantId,
          amountCents: awardedCents,
          source: 'halloween_round_reward',
          operationId: claimKey,
          description: `Halloween 2026: first finisher of bonus round ${definition.number}.`,
        });
        balanceCents = paid.balanceCents;
      }
      await tx`INSERT INTO reward_claims ${tx([{ claimKey, identityKey, rewardType: 'halloween_2026_' + roundId, period: '2026', userId, tenantId, amountCents: awardedCents, streak: 0, createdAt: now.toISOString() }])}`;
    }
    const completedAt = next === 10 ? now.toISOString() : null;
    if (player)
      await tx`UPDATE halloween_round_players SET stage=${next},updatedAt=${now.toISOString()},completedAt=${completedAt},rank=${rank},awardedCents=${awardedCents},rewardTenantId=${tenantId} WHERE id=${id}`;
    else
      await tx`INSERT INTO halloween_round_players ${tx([{ id, roundId, identityKey, userId, stage: next, updatedAt: now.toISOString(), completedAt, rank, awardedCents, rewardTenantId: tenantId }])}`;
    return { correct: true, completed: next === 10, stage: next, rank, awardedCents, tenantId, balanceCents };
  });
}
