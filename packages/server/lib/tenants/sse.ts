/**
 * SSE broadcast helpers for tenant events
 */
import type { Context } from 'hono';
import type { AppEnv } from '../hono-env';

/**
 * Broadcast tenant created event
 */
export function broadcastTenantCreated(
  c: Context<AppEnv>,
  tenantId: string,
  userId: string,
  data: { id: string; name: string; packageId: string; ownerUserId: string },
) {
  const sseBroadcaster = c.get('sseBroadcaster');
  if (sseBroadcaster) {
    sseBroadcaster.broadcast({
      type: 'tenant_created',
      tenantId,
      data,
      userId,
    });
  }
}

/**
 * Broadcast tenant deleted event
 */
export function broadcastTenantDeleted(c: Context<AppEnv>, tenantId: string, userId: string) {
  const sseBroadcaster = c.get('sseBroadcaster');
  if (sseBroadcaster) {
    sseBroadcaster.broadcast({
      type: 'tenant_deleted',
      tenantId,
      data: { tenantId },
      userId,
    });
  }
}

/**
 * Broadcast member added event
 */
export function broadcastMemberAdded(
  c: Context<AppEnv>,
  tenantId: string,
  actorUserId: string,
  memberUserId: string,
  role: string,
) {
  const sseBroadcaster = c.get('sseBroadcaster');
  if (sseBroadcaster) {
    sseBroadcaster.broadcast({
      type: 'member_added',
      tenantId,
      data: { userId: memberUserId, role, actorUserId },
      userId: memberUserId,
    });
  }
}

/**
 * Broadcast member removed event
 */
export function broadcastMemberRemoved(
  c: Context<AppEnv>,
  tenantId: string,
  actorUserId: string,
  memberUserId: string,
) {
  const sseBroadcaster = c.get('sseBroadcaster');
  if (sseBroadcaster) {
    sseBroadcaster.broadcast({
      type: 'member_removed',
      tenantId,
      data: { userId: memberUserId, actorUserId },
      userId: memberUserId,
    });
  }
}

/**
 * Broadcast member role updated event
 */
export function broadcastMemberRoleUpdated(
  c: Context<AppEnv>,
  tenantId: string,
  actorUserId: string,
  memberUserId: string,
  role: string,
) {
  const sseBroadcaster = c.get('sseBroadcaster');
  if (sseBroadcaster) {
    sseBroadcaster.broadcast({
      type: 'member_role_updated',
      tenantId,
      data: { userId: memberUserId, role, actorUserId },
      userId: memberUserId,
    });
  }
}

/**
 * Broadcast credits updated event
 */
export function broadcastCreditsUpdated(c: Context<AppEnv>, tenantId: string, balanceCents: number) {
  const sseBroadcaster = c.get('sseBroadcaster');
  if (sseBroadcaster) {
    try {
      sseBroadcaster.broadcast({
        type: 'credits_updated',
        tenantId,
        data: { tenantId, balanceCents },
      });
    } catch (e) {
      console.warn('[Credits Update] SSE broadcast failed:', e);
    }
  }
}
