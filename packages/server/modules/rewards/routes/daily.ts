import { getTeamPlan } from '../../../lib/plus';
/**
 * Daily rewards routes - claim daily rewards with streak bonuses
 */
import { HTTPException } from 'hono/http-exception';
import { Hono } from 'hono';
import type { AppEnv } from '../../../lib/hono-env';
import { requireMember } from '../../../lib/rewards/auth';
import { checkEconomyEligibility } from '../../../lib/economy';
import { AFK_RATE_PER_MINUTE_CENTS } from '../../../lib/rewards/constants';
import { getGlobalAFKStats } from '../../../lib/rewards/helpers';
import { claimDailyReward, dailyStatus } from '../../../lib/rewards/daily';
import { WalletError } from '../../../lib/wallet/service';
import { broadcastCreditsUpdated } from '../../../lib/tenants/sse';

const router = new Hono<AppEnv>();

// [GET /tenants/:tenantId/rewards] Get daily rewards status and AFK stats
router.get('/tenants/:tenantId/rewards', async (c) => {
  const { client } = c.get('db');
  const tenantId = c.req.param('tenantId');
  const ok = await requireMember(c, tenantId);
  if (!ok) return c.json({ error: 'Forbidden' }, 403);

  const eco = await checkEconomyEligibility(c, ok.userId);
  if (!eco.allowed) return c.json({ error: eco.error }, 403);

  const state = await dailyStatus(client, ok.userId);
  const [owner] = await client`SELECT ownerUserId FROM tenants WHERE id = ${tenantId}`;
  // Calculate active users and party mode - use global presence across all Nexus-Schokr users
  const afkStats = await getGlobalAFKStats(client);
  const plusMultiplier = (await getTeamPlan(client, tenantId)).plus ? 1.3 : 1;

  return c.json({
    daily: {
      canClaim: state.canClaim && owner?.ownerUserId === ok.userId,
      lastClaimISO: state.lastClaimISO,
      currentStreak: state.currentStreak,
      nextStreak: state.newStreak,
      baseRewardCents: state.baseRewardCents,
      streakBonusCents: state.streakBonusCents,
      totalRewardCents: state.totalRewardCents,
    },
    afk: {
      activeCount: afkStats.activeCount,
      ratePerMinuteCents: Math.round(AFK_RATE_PER_MINUTE_CENTS * plusMultiplier),
      plusMultiplier,
      partyMultiplier: afkStats.partyMultiplier,
      estimatedPerMinuteCents: Math.round(afkStats.estimatedPerMinuteCents * plusMultiplier),
    },
  });
});

// [POST /tenants/:tenantId/rewards/claim] Claim daily reward
router.post('/tenants/:tenantId/rewards/claim', async (c) => {
  const { client } = c.get('db');
  const tenantId = c.req.param('tenantId');
  const ok = await requireMember(c, tenantId);
  if (!ok) return c.json({ error: 'Forbidden' }, 403);

  const eco = await checkEconomyEligibility(c, ok.userId);
  if (!eco.allowed) return c.json({ error: eco.error }, 403);

  try {
    const result = await claimDailyReward(client, ok.userId, tenantId);
    broadcastCreditsUpdated(c, tenantId, result.balanceCents);
    return c.json(result);
  } catch (error) {
    if (error instanceof HTTPException) throw error;
    if (error instanceof WalletError) return c.json({ error: error.message }, error.status);
    console.error('[Rewards] Daily claim failed:', error);
    return c.json({ error: 'Failed to claim reward' }, 500);
  }
});

export default router;
