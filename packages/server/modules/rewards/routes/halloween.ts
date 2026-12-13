import roundRouter from './halloween-rounds';
import { Hono } from 'hono';
import {
  BONUS_PUMPKINS,
  HALLOWEEN_BONUS_REWARD_CENTS,
  HALLOWEEN_2026,
  PUMPKINS,
  type HalloweenStatus,
} from '@heliactyl/types/halloween';
import type { AppEnv } from '../../../lib/hono-env';
import { requireAuth } from '../../../lib/auth/auth';
import { createRateLimiter } from '../../../lib/ratelimit';
import { checkEconomyEligibility } from '../../../lib/economy';
import { grantDiscordRole, isDiscordGuildMember } from '../../../lib/discord-verification';
import { claimPumpkin, halloweenActive, pumpkinTicket, validPumpkinTicket } from '../../../lib/rewards/halloween';
import { broadcastCreditsUpdated } from '../../../lib/tenants/sse';

import { advanceBonusRitual, claimBonusPumpkin, isBonusPumpkin } from '../../../lib/rewards/halloween-bonus';

const router = new Hono<AppEnv>();
router.route('/', roundRouter);
const base = '/user/halloween2026';
router.get(base, async (c) => {
  const session = await requireAuth(c);
  if (!session) return c.json({ error: 'Unauthorized' }, 401);
  const { client } = c.get('db');
  const [player] =
    await client`SELECT p.*,t.name AS rewardTenantName FROM halloween_players p LEFT JOIN tenants t ON t.id=p.rewardTenantId WHERE p.userId=${session.userId}`;
  const found = player
    ? await client`SELECT pumpkinId FROM halloween_pumpkins WHERE identityKey=${player.identityKey} ORDER BY createdAt,id`
    : [];
  const leaderboard =
    await client`SELECT p.rank,p.completedAt,p.bonusCents,u.username,u.isPrivate,u.banned FROM halloween_players p LEFT JOIN users u ON u.id=p.userId WHERE p.rank IS NOT NULL ORDER BY p.rank LIMIT 100`;
  const bonusRows: Array<{ pumpkinId: string; unlockedAt: string | null; collectedAt: string | null }> = player
    ? await client`SELECT pumpkinId,unlockedAt,collectedAt FROM halloween_bonus_progress WHERE identityKey=${player.identityKey}`
    : [];
  const [bonusReward] =
    await client`SELECT r.createdAt,r.amountCents,t.name AS rewardTenantName FROM reward_claims r LEFT JOIN tenants t ON t.id=r.tenantId WHERE r.userId=${session.userId} AND r.rewardType='halloween_2026_bonus'`;
  return c.json({
    bonus: {
      found: bonusRows.filter((r) => r.collectedAt).map((r) => String(r.pumpkinId)),
      unlocked: bonusRows.filter((r) => r.unlockedAt).map((r) => String(r.pumpkinId)),
      total: BONUS_PUMPKINS.length,
      rewardCents: HALLOWEEN_BONUS_REWARD_CENTS,
      awardedCents: Number(bonusReward?.amountCents ?? 0),
      completedAt: bonusReward?.createdAt ?? null,
      rewardTenantName: bonusReward?.rewardTenantName ?? null,
    },
    active: halloweenActive(),
    startsAt: HALLOWEEN_2026.startsAt,
    endsAt: HALLOWEEN_2026.endsAt,
    found: found.map((r: { pumpkinId: string }) => String(r.pumpkinId)),
    total: PUMPKINS.length,
    completedAt: player?.completedAt ?? null,
    rank: player?.rank == null ? null : Number(player.rank),
    rewardCents: HALLOWEEN_2026.rewardCents,
    awardedCents: Number(player?.rewardCents ?? 0) + Number(player?.bonusCents ?? 0),
    bonusCents: Number(player?.bonusCents ?? 0),
    bonusesCents: [...HALLOWEEN_2026.bonusesCents],
    rewardTenantName: player?.rewardTenantName ?? null,
    leaderboard: leaderboard.map(
      (r: {
        rank: number;
        completedAt: string;
        bonusCents: number;
        username: string | null;
        isPrivate: boolean | number;
        banned: boolean | number;
      }) => ({
        rank: Number(r.rank),
        completedAt: String(r.completedAt),
        bonusCents: Number(r.bonusCents),
        username: r.isPrivate || r.banned || !r.username ? 'Private participant' : String(r.username),
      }),
    ),
  } satisfies HalloweenStatus);
});

router.post(base + '/encounters', async (c) => {
  const session = await requireAuth(c);
  if (!session) return c.json({ error: 'Unauthorized' }, 401);
  if (!halloweenActive()) return c.json({ items: [] });
  const rate = await createRateLimiter(c.get('redis'), 'halloween:encounters', {
    limit: 60,
    windowSeconds: 60,
    disabled: c.get('config').security.disableRateLimits,
  })(session.userId);
  if (!rate.allowed) return c.json({ error: 'Please slow down and try again in a moment.' }, 429);
  const body = await c.req.json().catch(() => null);
  if (typeof body?.spot !== 'string' || ![...PUMPKINS, ...BONUS_PUMPKINS].some((p) => p.id === body.spot))
    return c.json({ error: 'Invalid page.' }, 400);
  const secret = c.get('config').security.encryptionKey;
  if (!secret) return c.json({ error: 'The Halloween hunt is unavailable.' }, 503);
  if (isBonusPumpkin(body.spot)) {
    const { client } = c.get('db');
    const [unlocked] =
      await client`SELECT b.id FROM halloween_bonus_progress b JOIN halloween_players p ON p.identityKey=b.identityKey WHERE p.userId=${session.userId} AND b.pumpkinId=${body.spot} AND b.unlockedAt IS NOT NULL AND b.collectedAt IS NULL`;
    if (!unlocked) return c.json({ items: [] });
  }
  const expires = Date.now() + 5 * 60_000;
  return c.json({
    items: [...PUMPKINS, ...BONUS_PUMPKINS]
      .filter((p) => p.id === body.spot)
      .map((p) => ({
        id: p.id,
        expires,
        ticket: pumpkinTicket(secret, session.userId, p.id, expires),
      })),
  });
});

router.post(base + '/bonus/actions', async (c) => {
  const session = await requireAuth(c);
  if (!session) return c.json({ error: 'Unauthorized' }, 401);
  const rate = await createRateLimiter(c.get('redis'), 'halloween:rituals', {
    limit: 180,
    windowSeconds: 60,
    disabled: c.get('config').security.disableRateLimits,
  })(session.userId);
  if (!rate.allowed) return c.json({ error: 'Please slow down and try again in a moment.' }, 429);
  const body = await c.req.json().catch(() => null);
  if (!isBonusPumpkin(body?.id) || typeof body?.action !== 'string' || body.action.length > 64)
    return c.json({ error: 'Invalid ritual.' }, 400);
  const eligible = await checkEconomyEligibility(c, session.userId);
  if (!eligible.allowed) return c.json({ error: eligible.error }, 403);
  const { client } = c.get('db');
  const [user] = await client`SELECT discordId FROM users WHERE id=${session.userId}`;
  if (!user?.discordId) return c.json({ error: 'Link your Discord account before collecting pumpkins.' }, 403);
  return c.json(await advanceBonusRitual(client, session.userId, String(user.discordId), body.id, body.action));
});

router.post(base + '/claim', async (c) => {
  const session = await requireAuth(c);
  if (!session) return c.json({ error: 'Unauthorized' }, 401);
  const secret = c.get('config').security.encryptionKey;
  if (!secret) return c.json({ error: 'The Halloween hunt is unavailable.' }, 503);
  const body = await c.req.json().catch(() => null);
  if (
    typeof body?.id !== 'string' ||
    typeof body?.ticket !== 'string' ||
    !validPumpkinTicket(secret, session.userId, body.id, body.expires, body.ticket)
  )
    return c.json({ error: 'This pumpkin has faded. Reload this page and try again.' }, 400);
  const rate = await createRateLimiter(c.get('redis'), 'halloween:claim', {
    limit: 30,
    windowSeconds: 60,
    disabled: c.get('config').security.disableRateLimits,
  })(session.userId);
  if (!rate.allowed) return c.json({ error: 'Please slow down and try again in a moment.' }, 429);
  const eligible = await checkEconomyEligibility(c, session.userId);
  if (!eligible.allowed) return c.json({ error: eligible.error }, 403);
  const { client } = c.get('db');
  const [user] = await client`SELECT discordId FROM users WHERE id=${session.userId}`;
  if (!user?.discordId) return c.json({ error: 'Link your Discord account before collecting pumpkins.' }, 403);
  // Verify guild membership at payout, rather than making every hidden click wait for Discord.
  const bonus = isBonusPumpkin(body.id);
  const [count] = bonus
    ? await client`SELECT COUNT(*) AS count FROM halloween_bonus_progress h JOIN halloween_players p ON p.identityKey=h.identityKey WHERE p.userId=${session.userId} AND h.collectedAt IS NOT NULL`
    : await client`SELECT COUNT(*) AS count FROM halloween_pumpkins h JOIN halloween_players p ON p.identityKey=h.identityKey WHERE p.userId=${session.userId}`;
  if (
    Number(count.count) >= (bonus ? BONUS_PUMPKINS.length : PUMPKINS.length) - 1 &&
    !(await isDiscordGuildMember(String(user.discordId), c.get('config')))
  )
    return c.json({ error: 'Join the Discord server to claim your completion reward.' }, 403);
  const result = bonus
    ? await claimBonusPumpkin(client, session.userId, String(user.discordId), body.id)
    : await claimPumpkin(client, session.userId, String(user.discordId), body.id);
  if (result.tenantId && result.balanceCents != null) broadcastCreditsUpdated(c, result.tenantId, result.balanceCents);
  if (result.completed && !bonus) {
    const roleId = c.get('config').discord?.halloweenRoleId;
    if (roleId) {
      // Fire-and-forget; failure to grant the role must not fail the reward claim.
      void grantDiscordRole(String(user.discordId), roleId, c.get('config'));
    }
  }
  return c.json(result);
});

export default router;
