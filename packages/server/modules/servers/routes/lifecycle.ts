/**
 * Server lifecycle routes - power actions and reinstall
 */
import { Hono } from 'hono';
import type { AppEnv } from '../../../lib/hono-env';
import { PteroHttpError } from '../../../lib/ptero/http';
import { requireMember } from '../../../lib/servers/auth';
import { VALID_POWER_ACTIONS } from '../../../lib/servers/constants';
import { getTenantServer } from '../../../lib/servers/queries';

const router = new Hono<AppEnv>();

// Change server power state via Pterodactyl Client API
router.post('/:tenantId/servers/:id/power', async (c) => {
  const { client } = c.get('db');
  const ptero = c.get('ptero');
  const tenantId = c.req.param('tenantId');
  const r = await requireMember(c, tenantId);
  if (!r) return c.json({ error: 'Forbidden' }, 403);

  const id = c.req.param('id');
  const srv = await getTenantServer(client, tenantId, id);
  if (!srv) return c.json({ error: 'Server not found' }, 404);

  const body: Record<string, unknown> = await c.req.json().catch(() => ({}));
  const signalRaw = String(body?.['signal'] ?? '').toLowerCase();
  if (!VALID_POWER_ACTIONS.has(signalRaw)) {
    return c.json({ error: 'Invalid signal' }, 400);
  }

  try {
    await ptero.sendPowerSignal(srv.pteroIdentifier, signalRaw as 'start' | 'stop' | 'restart' | 'kill');
    return c.json({ ok: true });
  } catch (e) {
    console.error('[Server Power Error]:', e);
    return c.json({ error: 'Failed to change power state' }, 502);
  }
});

router.post('/:tenantId/servers/:id/settings/reinstall', async (c) => {
  const { client } = c.get('db');
  const ptero = c.get('ptero');
  const tenantId = c.req.param('tenantId');
  const r = await requireMember(c, tenantId);
  if (!r) return c.json({ error: 'Forbidden' }, 403);

  const id = c.req.param('id');
  const srv = await getTenantServer(client, tenantId, id);
  if (!srv) return c.json({ error: 'Server not found' }, 404);

  try {
    await ptero.reinstallServerByIdentifier(srv.pteroIdentifier);
    return c.json({ ok: true });
  } catch (e) {
    if (e instanceof PteroHttpError && e.status === 409) {
      return c.json(
        { error: 'The server is busy with another action. Wait for it to finish, then try reinstalling.' },
        409,
      );
    }
    console.error('[Server Reinstall Error]:', e);
    return c.json({ error: 'Failed to trigger reinstall' }, 502);
  }
});

export default router;
