/**
 * Authentication utilities for rewards routes
 */
import type { Context } from 'hono';
import type { AppEnv } from '../hono-env';
import { requireMembershipRBAC, verifyBearerSession } from '../auth/guards';

/**
 * Ensure the request's bearer session is a member of `tenantId`.
 * Returns the verified session with userId or null when unauthorized.
 */
import { hasTenantPermission } from '../tenants/rbac';

export async function requireMember(c: Context<AppEnv>, tenantId: string) {
  const result = await requireMembershipRBAC(c, tenantId);
  if (!result || !hasTenantPermission(result.access, 'rewards:view')) return null;
  return { userId: result.sess.userId };
}

/**
 * Verify bearer session and return the session record or null.
 */
export async function requireAuth(c: Context<AppEnv>) {
  return verifyBearerSession(c, { gate: true });
}
