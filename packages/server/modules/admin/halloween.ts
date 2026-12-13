import { z } from 'zod';
import { completeHalloween } from '../../lib/rewards/halloween-admin';
import { WalletError } from '../../lib/wallet/service';
import { broadcastCreditsUpdated } from '../../lib/tenants/sse';
import { grantDiscordRole } from '../../lib/discord-verification';
import { Hono } from 'hono';
import { BONUS_PUMPKINS, HALLOWEEN_2026, PUMPKINS } from '@heliactyl/types/halloween';
import type {
  AdminHalloweenOverview,
  AdminHalloweenDetail,
  AdminHalloweenParticipant,
} from '@heliactyl/types/admin-halloween';
import type { AppEnv } from '../../lib/hono-env';
import { halloweenActive } from '../../lib/rewards/halloween';

// Mounted behind the Admin module's session and Pterodactyl administrator guard.
const router = new Hono<AppEnv>();
router.get('/halloween', async (c) => {
  const { client } = c.get('db');
  const page = Math.max(1, Math.min(10000, Math.trunc(Number(c.req.query('page')) || 1)));
  const offset = (page - 1) * 25;
  const q = `%${(c.req.query('q') || '').trim().slice(0, 100).toLowerCase()}%`;
  const filter = c.req.query('filter') || 'all';
  if (!['all', 'main_complete', 'bonus_complete', 'both_complete', 'in_progress', 'restricted'].includes(filter))
    return c.json({ error: 'Unknown participation filter.' }, 400);
  const [players, [count], [summary], [collected], [paid]] = await Promise.all([
    client`SELECT p.userId AS id,u.username,u.email,u.id AS liveUserId,u.banned,u.economyLocked,p.identityKey,p.completedAt,p.rank,p.rewardCents,p.bonusCents,
      (SELECT COUNT(*) FROM halloween_pumpkins h WHERE h.identityKey=p.identityKey) AS mainFound,
      (SELECT MAX(createdAt) FROM halloween_pumpkins h WHERE h.identityKey=p.identityKey) AS mainLastAt,
      (SELECT COUNT(*) FROM halloween_bonus_progress b WHERE b.identityKey=p.identityKey AND b.collectedAt IS NOT NULL) AS bonusFound,
      (SELECT COUNT(*) FROM halloween_bonus_progress b WHERE b.identityKey=p.identityKey AND b.unlockedAt IS NOT NULL) AS bonusUnlocked,
      (SELECT MAX(CASE WHEN collectedAt > updatedAt THEN collectedAt ELSE updatedAt END) FROM halloween_bonus_progress b WHERE b.identityKey=p.identityKey) AS bonusLastAt,
      r.completedAt AS bonusCompletedAt,COALESCE(r.amountCents,0) AS bonusAwardedCents,
      (SELECT COALESCE(SUM(awardedCents),0) FROM halloween_round_players rp WHERE rp.identityKey=p.identityKey) AS roundAwardedCents
      FROM halloween_players p LEFT JOIN users u ON u.id=p.userId
      LEFT JOIN (SELECT identityKey,MAX(createdAt) AS completedAt,SUM(amountCents) AS amountCents FROM reward_claims WHERE rewardType='halloween_2026_bonus' GROUP BY identityKey) r ON r.identityKey=p.identityKey
      WHERE (LOWER(COALESCE(u.username,'')) LIKE ${q} OR LOWER(COALESCE(u.email,'')) LIKE ${q} OR LOWER(p.userId) LIKE ${q} OR LOWER(p.identityKey) LIKE ${q})
      AND (${filter}='all' OR (${filter}='main_complete' AND p.completedAt IS NOT NULL) OR (${filter}='bonus_complete' AND r.completedAt IS NOT NULL) OR (${filter}='both_complete' AND p.completedAt IS NOT NULL AND r.completedAt IS NOT NULL) OR (${filter}='in_progress' AND (p.completedAt IS NULL OR r.completedAt IS NULL)) OR (${filter}='restricted' AND (u.banned=TRUE OR u.economyLocked=TRUE)))
      ORDER BY CASE WHEN COALESCE((SELECT MAX(CASE WHEN b.collectedAt > b.updatedAt THEN b.collectedAt ELSE b.updatedAt END) FROM halloween_bonus_progress b WHERE b.identityKey=p.identityKey),'') > COALESCE((SELECT MAX(h.createdAt) FROM halloween_pumpkins h WHERE h.identityKey=p.identityKey),'') THEN (SELECT MAX(CASE WHEN b.collectedAt > b.updatedAt THEN b.collectedAt ELSE b.updatedAt END) FROM halloween_bonus_progress b WHERE b.identityKey=p.identityKey) ELSE (SELECT MAX(h.createdAt) FROM halloween_pumpkins h WHERE h.identityKey=p.identityKey) END DESC,p.userId LIMIT 25 OFFSET ${offset}`,
    client`SELECT COUNT(*) AS total FROM halloween_players p LEFT JOIN users u ON u.id=p.userId
      LEFT JOIN (SELECT identityKey,MAX(createdAt) AS completedAt FROM reward_claims WHERE rewardType='halloween_2026_bonus' GROUP BY identityKey) r ON r.identityKey=p.identityKey
      WHERE (LOWER(COALESCE(u.username,'')) LIKE ${q} OR LOWER(COALESCE(u.email,'')) LIKE ${q} OR LOWER(p.userId) LIKE ${q} OR LOWER(p.identityKey) LIKE ${q})
      AND (${filter}='all' OR (${filter}='main_complete' AND p.completedAt IS NOT NULL) OR (${filter}='bonus_complete' AND r.completedAt IS NOT NULL) OR (${filter}='both_complete' AND p.completedAt IS NOT NULL AND r.completedAt IS NOT NULL) OR (${filter}='in_progress' AND (p.completedAt IS NULL OR r.completedAt IS NULL)) OR (${filter}='restricted' AND (u.banned=TRUE OR u.economyLocked=TRUE)))`,
    client`SELECT COUNT(*) AS participants,COALESCE(SUM(CASE WHEN completedAt IS NOT NULL THEN 1 ELSE 0 END),0) AS mainCompleted FROM halloween_players`,
    client`SELECT (SELECT COUNT(*) FROM halloween_pumpkins) AS mainCollected,(SELECT COUNT(*) FROM halloween_bonus_progress WHERE collectedAt IS NOT NULL) AS bonusCollected`,
    client`SELECT COALESCE(SUM(amountCents),0) AS awardedCents,COALESCE(SUM(CASE WHEN rewardType='halloween_2026_bonus' THEN 1 ELSE 0 END),0) AS bonusCompleted FROM reward_claims WHERE rewardType IN ('halloween_2026','halloween_2026_bonus','halloween_2026_round2','halloween_2026_round3')`,
  ]);
  const items = players.map((p: Record<string, unknown>): AdminHalloweenParticipant => ({
    id: String(p.id),
    username: p.username == null ? null : String(p.username),
    email: p.email == null ? null : String(p.email),
    deleted: p.liveUserId == null,
    restricted: !!(p.banned || p.economyLocked),
    discordId: String(p.identityKey).replace('halloween-2026:discord:', ''),
    mainFound: Number(p.mainFound),
    mainCompletedAt: p.completedAt == null ? null : String(p.completedAt),
    rank: p.rank == null ? null : Number(p.rank),
    bonusFound: Number(p.bonusFound),
    bonusUnlocked: Number(p.bonusUnlocked),
    bonusCompletedAt: p.bonusCompletedAt == null ? null : String(p.bonusCompletedAt),
    awardedCents:
      Number(p.rewardCents) + Number(p.bonusCents) + Number(p.bonusAwardedCents) + Number(p.roundAwardedCents),
    lastActivityAt:
      [p.mainLastAt, p.bonusLastAt]
        .filter((v): v is string => typeof v === 'string')
        .toSorted()
        .at(-1) ?? null,
  }));
  return c.json({
    active: halloweenActive(),
    startsAt: HALLOWEEN_2026.startsAt,
    endsAt: HALLOWEEN_2026.endsAt,
    summary: {
      participants: Number(summary.participants),
      mainCompleted: Number(summary.mainCompleted),
      bonusCompleted: Number(paid.bonusCompleted),
      mainCollected: Number(collected.mainCollected),
      bonusCollected: Number(collected.bonusCollected),
      awardedCents: Number(paid.awardedCents),
    },
    items,
    page,
    total: Number(count.total),
  } satisfies AdminHalloweenOverview);
});
router.get('/halloween/players/:id', async (c) => {
  const { client } = c.get('db');
  const userId = c.req.param('id');
  const [player] = await client`SELECT identityKey FROM halloween_players WHERE userId=${userId}`;
  if (!player) return c.json({ error: 'Participant not found.' }, 404);
  const [main, bonus, rewards] = await Promise.all([
    client`SELECT pumpkinId,createdAt FROM halloween_pumpkins WHERE identityKey=${player.identityKey}`,
    client`SELECT pumpkinId,unlockedAt,collectedAt FROM halloween_bonus_progress WHERE identityKey=${player.identityKey}`,
    client`SELECT r.rewardType,r.amountCents,r.createdAt,t.name AS teamName FROM reward_claims r LEFT JOIN tenants t ON t.id=r.tenantId WHERE r.identityKey=${player.identityKey} AND r.rewardType IN ('halloween_2026','halloween_2026_bonus','halloween_2026_round2','halloween_2026_round3') ORDER BY r.createdAt`,
  ]);
  const mainById = new Map<string, string>(
    main.map((r: { pumpkinId: string; createdAt: string }) => [String(r.pumpkinId), String(r.createdAt)]),
  );
  const bonusById = new Map<string, { unlockedAt: string | null; collectedAt: string | null }>(
    bonus.map((r: { pumpkinId: string; unlockedAt: string | null; collectedAt: string | null }) => [
      String(r.pumpkinId),
      r,
    ]),
  );
  return c.json({
    userId,
    main: PUMPKINS.map((p) => ({ id: p.id, collectedAt: mainById.get(p.id) ?? null })),
    bonus: BONUS_PUMPKINS.map((p) => ({
      id: p.id,
      name: p.name,
      unlockedAt: bonusById.get(p.id)?.unlockedAt ?? null,
      collectedAt: bonusById.get(p.id)?.collectedAt ?? null,
    })),
    rewards: rewards.map(
      (r: { rewardType: string; amountCents: number; createdAt: string; teamName: string | null }) => ({
        type: r.rewardType,
        amountCents: Number(r.amountCents),
        createdAt: String(r.createdAt),
        teamName: r.teamName,
      }),
    ),
  } satisfies AdminHalloweenDetail);
});
router.post('/halloween/players/:id/complete', async (c) => {
  const parsed = z
    .object({
      hunt: z.enum(['main', 'bonus', 'both']),
      awardCredits: z.boolean(),
      reason: z.string().trim().min(8).max(512),
    })
    .strict()
    .safeParse(await c.req.json().catch(() => null));
  if (!parsed.success)
    return c.json({ error: 'Choose a hunt, a reward option, and a reason of 8–512 characters.' }, 400);
  try {
    const result = await completeHalloween(c.get('db'), c.get('adminUserId'), c.req.param('id'), parsed.data);
    if (result.balanceCents != null) broadcastCreditsUpdated(c, result.tenantId, result.balanceCents);
    const roleId = c.get('config').discord?.halloweenRoleId;
    if (result.mainCompleted && roleId) void grantDiscordRole(result.discordId, roleId, c.get('config'));
    return c.json({ ok: true, awardedCents: result.awardedCents });
  } catch (error) {
    if (error instanceof WalletError) return c.json({ error: error.message }, error.status);
    throw error;
  }
});
export default router;
