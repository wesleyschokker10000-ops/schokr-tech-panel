import { zodErrorResponse } from '../../../lib/schemas';
/**
 * Tenant password management routes (Pterodactyl SFTP)
 */
import { Hono } from 'hono';
import type { AppEnv } from '../../../lib/hono-env';
import { requireTenantPermission } from '../../../lib/tenants/auth';
import { setTenantPasswordSchema } from '../../../lib/tenants/schemas';
import { updateTenantPassword, rotateTenantPassword, getTenantPassword } from '../../../lib/tenants/pterodactyl';

const router = new Hono<AppEnv>();

// [GET /:tenantId/password] Returns the current global SFTP password for the tenant (any member).
router.get('/:tenantId/password', async (c) => {
  const tenantId = c.req.param('tenantId');
  const r = await requireTenantPermission(c, tenantId, 'team:settings:view');
  if (!r) return c.json({ error: 'Forbidden' }, 403);

  try {
    const plain = await getTenantPassword(c, tenantId);
    if (!plain) return c.json({ error: 'No tenant account' }, 404);
    return c.json({ password: plain });
  } catch {
    return c.json({ error: 'Failed to retrieve password' }, 500);
  }
});

// [POST /:tenantId/password] Sets the global SFTP password explicitly (owner only).
router.post('/:tenantId/password', async (c) => {
  const audit = c.get('audit');
  const tenantId = c.req.param('tenantId');
  const r = await requireTenantPermission(c, tenantId, 'team:settings:manage');
  if (!r) return c.json({ error: 'Forbidden' }, 403);

  const parsed = setTenantPasswordSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json(zodErrorResponse(parsed.error), 400);
  const provided = parsed.data.password;

  try {
    await updateTenantPassword(c, tenantId, provided);
    await audit.log(r.sess.userId, 'account:update', 'user', { tenantId, metadata: { tenantPasswordSet: tenantId } });
    return c.json({ ok: true });
  } catch {
    return c.json({ error: 'Pterodactyl unavailable' }, 502);
  }
});

// [POST /:tenantId/password/rotate] Rotates the Pterodactyl account password for the tenant. Owner only.
router.post('/:tenantId/password/rotate', async (c) => {
  const audit = c.get('audit');
  const tenantId = c.req.param('tenantId');
  const r = await requireTenantPermission(c, tenantId, 'team:settings:manage');
  if (!r) return c.json({ error: 'Forbidden' }, 403);

  try {
    const plain = await rotateTenantPassword(c, tenantId);
    await audit.log(r.sess.userId, 'account:update', 'user', {
      tenantId,
      metadata: { tenantPasswordRotated: tenantId },
    });
    return c.json({ password: plain });
  } catch {
    return c.json({ error: 'Pterodactyl unavailable' }, 502);
  }
});

export default router;
