import { Hono } from 'hono';
import type { AppEnv } from '../../../lib/hono-env';
import { requireMember } from '../../../lib/rewards/auth';
import { checkEconomyEligibility } from '../../../lib/economy';
import { broadcastGlobalAfkStats } from '../../../lib/rewards/helpers';
import { startAfk, heartbeatAfk } from '../../../lib/rewards/afk';
import { getCapConfig, isCapEnabled, verifyCap } from '../../../lib/auth/cap';

const router = new Hono<AppEnv>();
router.post('/tenants/:tenantId/rewards/afk/:action', async (c) => {
  const tenantId = c.req.param('tenantId');
  const action = c.req.param('action');
  if (!['start', 'heartbeat', 'stop'].includes(action)) return c.json({ error: 'Unknown AFK action' }, 404);
  const member = await requireMember(c, tenantId);
  if (!member) return c.json({ error: 'Forbidden' }, 403);
  const { client } = c.get('db');
  if (action === 'stop') {
    await client`DELETE FROM afk_sessions WHERE userId = ${member.userId} AND tenantId = ${tenantId}`;
  } else {
    const eligibility = await checkEconomyEligibility(c, member.userId);
    if (!eligibility.allowed) return c.json({ error: eligibility.error }, 403);
    if (action === 'start' && isCapEnabled(c)) {
      const body: unknown = await c.req.json().catch(() => ({}));
      const token =
        body && typeof body === 'object' && 'capToken' in body && typeof body.capToken === 'string'
          ? body.capToken
          : '';
      if (!token) return c.json({ error: 'Security check required' }, 400);
      const cap = getCapConfig(c);
      const verified = await verifyCap(String(cap.verifyUrl), String(cap.secretKey), token, c);
      if (!verified.success) return c.json({ error: verified.error }, 400);
    }
    if (action === 'start') await startAfk(client, member.userId, tenantId);
    else await heartbeatAfk(client, member.userId, tenantId);
  }
  await broadcastGlobalAfkStats(client, c.get('sseBroadcaster'));
  return c.json({ ok: true });
});
export default router;
