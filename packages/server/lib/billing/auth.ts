/**
 * Authentication utilities for billing routes
 */
import type { Context } from 'hono';
import type { AppEnv } from '../hono-env';
import { requireMembershipRBAC } from '../auth/guards';

/**
 * Ensure the request's bearer session is a member of `tenantId`.
 * Returns the verified session or null when unauthorized.
 */
import { hasTenantPermission } from '../tenants/rbac';

export async function requireMember(c: Context<AppEnv>, tenantId: string) {
  const result = await requireMembershipRBAC(c, tenantId);
  if (!result || !hasTenantPermission(result.access, c.req.method === 'GET' ? 'billing:view' : 'billing:manage'))
    return null;
  return result;
}
