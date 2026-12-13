import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../../../lib/hono-env';
import { requireAuth } from '../../../lib/auth/auth';
import { checkEconomyEligibility } from '../../../lib/economy';
import { createRateLimiter } from '../../../lib/ratelimit';
import { isDiscordGuildMember } from '../../../lib/discord-verification';
import { broadcastCreditsUpdated } from '../../../lib/tenants/sse';
import { WalletError } from '../../../lib/wallet/service';
import {
  loadRoundMaterial,
  roundDefinition,
  roundOpen,
  roundStatus,
  submitRoundAnswer,
} from '../../../lib/rewards/halloween-rounds';

const router = new Hono<AppEnv>();
const base = '/user/halloween2026/rounds';
router.get(base, async (c) => {
  const session = await requireAuth(c);
  if (!session) return c.json({ error: 'Unauthorized' }, 401);
  return c.json(await roundStatus(c.get('db').client, session.userId, await loadRoundMaterial()));
});
router.post(base + '/:id/answer', async (c) => {
  const session = await requireAuth(c);
  if (!session) return c.json({ error: 'Unauthorized' }, 401);
  try {
    const definition = roundDefinition(c.req.param('id') ?? '');
    if (!roundOpen(definition.id)) return c.json({ error: 'This round is not open.' }, 409);
    const rate = await createRateLimiter(c.get('redis'), 'halloween:round-answer:' + definition.id, {
      limit: 5,
      windowSeconds: 60,
      disabled: c.get('config').security.disableRateLimits,
    })(session.userId);
    if (!rate.allowed)
      return c.json({ error: 'Five attempts per minute. Take a moment to work through the inscription.' }, 429);
    const body = z
      .object({ stage: z.number().int().min(0).max(9), answer: z.string().trim().min(1).max(128) })
      .strict()
      .safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'Enter a valid key for the current stage.' }, 400);
    const eligible = await checkEconomyEligibility(c, session.userId);
    if (!eligible.allowed) return c.json({ error: eligible.error }, 403);
    const { client } = c.get('db');
    const [user] = await client`SELECT discordId FROM users WHERE id=${session.userId}`;
    if (!user?.discordId) return c.json({ error: 'Link your Discord account before entering the hunt.' }, 403);
    const material = await loadRoundMaterial();
    if (!material) return c.json({ error: 'The round is temporarily unavailable.' }, 503);
    if (body.data.stage === 9 && !(await isDiscordGuildMember(String(user.discordId), c.get('config'))))
      return c.json({ error: 'Join the Discord server before finishing the round.' }, 403);
    const result = await submitRoundAnswer(
      client,
      session.userId,
      String(user.discordId),
      definition.id,
      body.data.stage,
      body.data.answer,
      material,
    );
    if (result.tenantId && result.balanceCents != null)
      broadcastCreditsUpdated(c, result.tenantId, result.balanceCents);
    return c.json(result);
  } catch (error) {
    if (error instanceof WalletError) return c.json({ error: error.message }, error.status);
    throw error;
  }
});
export default router;
