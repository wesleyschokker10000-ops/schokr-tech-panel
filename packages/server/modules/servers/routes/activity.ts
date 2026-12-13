/**
 * Activity log routes
 */
import { Hono } from 'hono';
import type { AppEnv } from '../../../lib/hono-env';
import { requireMember } from '../../../lib/servers/auth';
import { mapServerActivity } from '../../../lib/servers/mappers';
import { getTenantServer } from '../../../lib/servers/queries';

const router = new Hono<AppEnv>();

router.get('/:tenantId/servers/:id/activity', async (c) => {
  const { client } = c.get('db');
  const ptero = c.get('ptero');
  const tenantId = c.req.param('tenantId');
  const r = await requireMember(c, tenantId);
  if (!r) return c.json({ error: 'Forbidden' }, 403);

  const id = c.req.param('id');
  const srv = await getTenantServer(client, tenantId, id);
  if (!srv) return c.json({ error: 'Server not found' }, 404);

  try {
    const local = await client<
      Array<{ id: string; action: string; createdAt: string; actorUsername: string | null; actorEmail: string | null }>
    >`
      SELECT a.id, a.action, a.createdAt, u.username AS actorUsername, u.email AS actorEmail FROM server_activity a
      LEFT JOIN users u ON u.id = a.userId WHERE a.serverId = ${id} AND a.tenantId = ${tenantId} ORDER BY a.createdAt DESC LIMIT 100`;
    const activity = await ptero.listServerActivity(srv.pteroIdentifier).catch((error: unknown) => {
      if (!local.length) throw error;
      return [];
    });
    const mapped = activity.map(mapServerActivity);

    const [userRow] = (await client`
      SELECT isAdmin
      FROM users
      WHERE id = ${r.sess.userId}
      LIMIT 1
    `) as [{ isAdmin: number }?];
    const includeIp = Boolean(userRow?.isAdmin);

    const items = mapped.map((entry) => ({
      ...entry,
      ip: includeIp ? entry.ip : null,
    }));

    return c.json({
      items: [
        ...local.map((entry) => ({
          uuid: entry.id,
          action: entry.action,
          actorUsername: entry.actorUsername,
          actorEmail: entry.actorEmail,
          description: '',
          occurredAt: entry.createdAt,
          ip: null,
          context: null,
        })),
        ...items,
      ].toSorted((a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime()),
    });
  } catch (error) {
    console.error('[Server Activity Load Error]:', error);
    return c.json({ error: 'Failed to load server activity' }, 502);
  }
});

export default router;
