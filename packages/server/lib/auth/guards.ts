/**
 * Canonical bearer-token / membership auth primitives.
 *
 * The module-specific auth files (lib/auth/auth.ts, lib/tenants/auth.ts,
 * lib/servers/auth.ts, lib/billing/auth.ts, lib/rewards/auth.ts) are thin
 * wrappers over these helpers. Their semantic divergences are intentional
 * and preserved exactly:
 * - lib/auth/auth.ts requireAuth: bearer token -> sessions.verify only,
 *   no discord/canUseProtectedFeatures gate.
 * - lib/tenants/auth.ts requireAuth: same as above (no gate).
 * - lib/rewards/auth.ts requireAuth: bearer token -> sessions.verify PLUS
 *   the canUseProtectedFeatures gate.
 * - lib/tenants/auth.ts requireMember: gate + full RBAC via
 *   resolveTenantAccess; returns { sess, role, access }.
 * - lib/servers/auth.ts requireMember: gate + full RBAC; returns
 *   { sess, access } (no role field).
 * - lib/billing/auth.ts requireMember: gate + raw tenant_members membership
 *   check only (no RBAC); returns { sess }.
 * - lib/rewards/auth.ts requireMember: same membership-only check; returns
 *   { userId }.
 */
import type { Context } from 'hono';
import type { AppEnv } from '../hono-env';
import { canUseProtectedFeatures } from '../discord-gate';
import { resolveTenantAccess } from '../tenants/rbac';

/**
 * Extract the bearer token from the Authorization header ('' when absent).
 */
export function getBearerToken(c: Context<AppEnv>): string {
  const auth = c.req.header('authorization') || '';
  return auth.startsWith('Bearer ') ? auth.slice(7) : '';
}

/**
 * Verify the bearer session; when `gate` is set, additionally apply the
 * canUseProtectedFeatures gate. Returns the session record or null.
 */
export async function verifyBearerSession(c: Context<AppEnv>, opts?: { gate?: boolean; token?: string }) {
  const sessions = c.get('sessions');
  const token = opts?.token ?? getBearerToken(c);
  if (!token) return null;
  const sess = await sessions.verify(token);
  if (!sess) return null;
  // Reject banned users platform-wide. Every requireAuth/requireMember path
  // funnels through here, so a banned account is refused on every API route
  // regardless of an unexpired session token.
  const { client } = c.get('db');
  const [u] = (await client`SELECT banned FROM users WHERE id = ${sess.userId} LIMIT 1`) as [
    { banned?: number | boolean }?,
  ];
  if (!u || u.banned) return null;
  if (opts?.gate && !(await canUseProtectedFeatures(c, sess.userId))) return null;
  return sess;
}

/**
 * Gated membership with full RBAC: resolves the member's tenant access.
 */
export async function requireMembershipRBAC(c: Context<AppEnv>, tenantId: string) {
  const sess = await verifyBearerSession(c, { gate: true });
  if (!sess) return null;
  const access = await resolveTenantAccess(c, tenantId, sess.userId);
  if (!access) return null;
  return { sess, role: access.role, access };
}

/**
 * Gated membership via a raw tenant_members row check (no RBAC).
 */
export async function requireMembershipOnly(c: Context<AppEnv>, tenantId: string) {
  const sess = await verifyBearerSession(c, { gate: true });
  if (!sess) return null;
  const { client } = c.get('db');
  const [m] =
    (await client`SELECT 1 FROM tenant_members WHERE tenantId = ${tenantId} AND userId = ${sess.userId} LIMIT 1`) as [
      unknown?,
    ];
  if (!m) return null;
  return { sess };
}
