/**
 * Authentication utilities for tenant routes
 */
import type { Context } from 'hono';
import type { AppEnv } from '../hono-env';
import { requireMembershipRBAC, verifyBearerSession } from '../auth/guards';
import type { TenantPermission } from './rbac';
import { hasTenantPermission } from './rbac';

/**
 * Verify bearer session and return the session record or null.
 */
export async function requireAuth(c: Context<AppEnv>) {
  return verifyBearerSession(c);
}

/**
 * Ensure the request's bearer session is a member of `tenantId`.
 * Returns both the session and the member role.
 */
export async function requireMember(c: Context<AppEnv>, tenantId: string) {
  return requireMembershipRBAC(c, tenantId);
}

/**
 * Ensure the request's bearer session is an owner of `tenantId`.
 */
export async function requireOwner(c: Context<AppEnv>, tenantId: string) {
  const result = await requireMember(c, tenantId);
  if (!result || result.role !== 'owner') return null;
  return result;
}

export async function requireTenantPermission(
  c: Context<AppEnv>,
  tenantId: string,
  permission: TenantPermission,
  opts?: { serverId?: string; dashboardSection?: string },
) {
  const result = await requireMember(c, tenantId);
  if (!result) return null;
  if (!hasTenantPermission(result.access, permission, opts)) return null;
  return result;
}
