/**
 * Authentication utilities for server routes
 */
import type { Context } from 'hono';
import type { AppEnv } from '../hono-env';
import { requireMembershipRBAC } from '../auth/guards';
import type { TenantPermission } from '../tenants/rbac';
import { hasTenantPermission } from '../tenants/rbac';

/**
 * Ensure the request's bearer session is a member of `tenantId`.
 * Returns the verified session or null when unauthorized.
 */
export async function requireMember(c: Context<AppEnv>, tenantId: string) {
  const result = await requireMembershipRBAC(c, tenantId);
  if (!result) return null;
  return { sess: result.sess, access: result.access };
}

export async function requireServerPermission(
  c: Context<AppEnv>,
  tenantId: string,
  permission: TenantPermission,
  opts?: { serverId?: string },
) {
  const result = await requireMember(c, tenantId);
  if (!result) return null;
  if (!hasTenantPermission(result.access, permission, opts)) return null;
  return result;
}
