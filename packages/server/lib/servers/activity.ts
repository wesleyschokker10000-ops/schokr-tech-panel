import { randomUUID } from 'node:crypto';
import type { Context } from 'hono';
import type { AppEnv } from '../hono-env';

/** Record completed user mutations, never reads, credentials, or command contents. */
export async function recordServerActivity(
  c: Context<AppEnv>,
  tenantId: string,
  serverId: string,
  userId: string,
  action: string,
) {
  try {
    const { client } = c.get('db');
    const createdAt = new Date().toISOString();
    await client`INSERT INTO server_activity ${client([{ id: randomUUID(), tenantId, serverId, userId, action, createdAt }])}`;
    await c.get('audit').log(userId, 'server:action', 'user', { tenantId, metadata: { serverId, action } });
    const [actor] = await client`SELECT id, email, username, avatarUrl FROM users WHERE id = ${userId}`;
    c.get('sseBroadcaster')?.broadcast({
      type: 'server_updated',
      tenantId,
      data: { id: serverId, serverId, lastActivity: { action, createdAt, actor: actor ?? null } },
    });
  } catch (error) {
    // An observability failure must not change the result of a completed external action.
    console.error('[Server activity] Could not record completed action:', error);
  }
}
