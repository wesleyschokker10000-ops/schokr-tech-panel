/**
 * Transfer-eligibility override (management API).
 *
 * The 30-day account-age gate has been removed. Transfers now require a linked
 * Discord account when Discord OAuth is enabled. This flag is retained for
 * older clients and is no longer consulted.
 */
import { Hono } from 'hono';
import type { Context } from 'hono';
import type { AppEnv } from '../../../lib/hono-env';
import { findTenant } from '../../../lib/management-api/helpers';

const router = new Hono<AppEnv>();

const ABUSE_NOTE =
  'The 30-day transfer wait has been removed. A linked Discord account is required for the economy when Discord OAuth is enabled.';

// POST /api/management/transfers/enable
// Body: { identifier: string (tenantId | handle); enabled?: boolean (default true) }
// Flips the owning user's transfersVerified flag. The flag is no longer read.
router.post('/transfers/enable', async (c: Context<AppEnv>) => {
  const body: Record<string, unknown> = await c.req.json().catch(() => ({}));
  const identifier = typeof body.identifier === 'string' ? body.identifier : '';
  if (!identifier) return c.json({ error: 'Missing required field: identifier' }, 400);
  const enabled = body.enabled === undefined ? true : Boolean(body.enabled);

  const { client } = c.get('db');
  const tenant = await findTenant(client, identifier);
  if (!tenant) return c.json({ error: 'Tenant not found' }, 404);

  await client`
    UPDATE users SET transfersVerified = ${enabled ? 1 : 0}, updatedAt = ${new Date().toISOString()}
    WHERE id = ${tenant.ownerUserId}
  `;

  return c.json({
    success: true,
    tenantId: tenant.id,
    ownerUserId: tenant.ownerUserId,
    transfersVerified: enabled,
    note: ABUSE_NOTE,
  });
});

export default router;
