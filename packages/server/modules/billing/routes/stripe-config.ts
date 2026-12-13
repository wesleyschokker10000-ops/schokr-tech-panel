/**
 * Stripe configuration routes
 */
import { Hono } from 'hono';
import type { AppEnv } from '../../../lib/hono-env';
import { requireMember } from '../../../lib/billing/auth';

const router = new Hono<AppEnv>();

// Get Stripe publishable key
router.get('/:tenantId/billing/stripe/public-key', async (c) => {
  const cfg = c.get('config');
  const tenantId = c.req.param('tenantId');
  const r = await requireMember(c, tenantId);
  if (!r) return c.json({ error: 'Forbidden' }, 403);
  const key = cfg.billing?.stripe?.publishableKey;
  if (!key) return c.json({ error: 'Billing not configured' }, 400);
  return c.json({ publishableKey: key });
});

export default router;
