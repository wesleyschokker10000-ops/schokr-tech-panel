import { zodErrorResponse } from '../../../lib/schemas';
/**
 * Tenant member management routes
 */
import { Hono } from 'hono';
import type { AppEnv } from '../../../lib/hono-env';
import { requireOwner, requireTenantPermission } from '../../../lib/tenants/auth';
import { broadcastMemberAdded, broadcastMemberRemoved } from '../../../lib/tenants/sse';
import { addMemberByEmailSchema, addMemberSchema } from '../../../lib/tenants/schemas';
import { canDelegateRole, parseRoleRef } from '../../../lib/tenants/rbac';
import type { MemberRow, RoleRow, TenantPteroAccountRow, UserRow } from '../../../lib/tenants/types';

const router = new Hono<AppEnv>();

/** Row of the member listing join (tenant_members x users) */
interface MemberListRow {
  userId: string;
  role: string;
  email: string | null;
  username: string | null;
  avatarUrl: string | null;
}

/** JSON body of POST /:tenantId/transfer */
interface TransferOwnershipBody {
  userId?: string;
}

async function resolveAssignableRole(client: AppEnv['Variables']['db']['client'], tenantId: string, rawRole: unknown) {
  const nextRole = String(rawRole || 'user').trim() || 'user';
  if (nextRole === 'owner' || nextRole === 'user') return nextRole;
  const customRoleId = parseRoleRef(nextRole) || nextRole;
  const [role] = await client<
    [Pick<RoleRow, 'id'>?]
  >`SELECT id FROM tenant_roles WHERE id = ${customRoleId} AND tenantId = ${tenantId} LIMIT 1`;
  if (!role) return null;
  return `role:${customRoleId}`;
}

// [GET /:tenantId/members] Lists members and roles for a tenant.
router.get('/:tenantId/members', async (c) => {
  const { client } = c.get('db');
  const tenantId = c.req.param('tenantId');
  const r = await requireTenantPermission(c, tenantId, 'team:members:view');
  if (!r) return c.json({ error: 'Forbidden' }, 403);
  const rows = await client<
    MemberListRow[]
  >`SELECT tm.userId, tm.role, u.email, u.username, u.avatarUrl FROM tenant_members tm JOIN users u ON u.id = tm.userId WHERE tm.tenantId = ${tenantId}`;
  const customRoleIds = Array.from(new Set(rows.map((m) => parseRoleRef(m.role)).filter(Boolean))) as string[];
  const rolesById = new Map<string, string>();
  if (customRoleIds.length > 0) {
    const roleRows = await client<
      Pick<RoleRow, 'id' | 'name'>[]
    >`SELECT id, name FROM tenant_roles WHERE tenantId = ${tenantId} AND id IN ${client(customRoleIds)}`;
    for (const role of roleRows) rolesById.set(String(role.id), String(role.name || 'Custom role'));
  }
  const items = rows.map((row) => {
    const customRoleId = parseRoleRef(row.role);
    const roleName =
      row.role === 'owner'
        ? 'Owner'
        : row.role === 'user'
          ? 'Member'
          : customRoleId
            ? rolesById.get(customRoleId) || 'Custom role'
            : 'Member';
    return { ...row, customRoleId: customRoleId || null, roleName };
  });
  return c.json({ items });
});

// [POST /:tenantId/members] Adds a member (userId) to the tenant as role 'user'. Owner only.
router.post('/:tenantId/members', async (c) => {
  const { client } = c.get('db');
  const audit = c.get('audit');
  const tenantId = c.req.param('tenantId');
  const r = await requireTenantPermission(c, tenantId, 'team:members:manage');
  if (!r) return c.json({ error: 'Forbidden' }, 403);

  const parsed = addMemberSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json(zodErrorResponse(parsed.error), 400);
  const { userId } = parsed.data;
  const role = await resolveAssignableRole(client, tenantId, parsed.data.role);
  if (!role) return c.json({ error: 'Role not found' }, 404);
  if (role === 'owner' && r.role !== 'owner') return c.json({ error: 'Only owners can assign owner role' }, 403);
  if (!(await canDelegateRole(client, tenantId, r.access, role)))
    return c.json({ error: 'Cannot grant permissions or scopes you do not hold' }, 403);
  const [u] = await client<[Pick<UserRow, 'id'>?]>`SELECT id FROM users WHERE id = ${userId} LIMIT 1`;
  if (!u) return c.json({ error: 'User not found' }, 404);

  // Add member with selected role (defaults to user)
  await client`INSERT OR IGNORE INTO tenant_members ${client([{ tenantId, userId, role }])}`;

  broadcastMemberAdded(c, tenantId, r.sess.userId, userId, role);

  await audit.log(r.sess.userId, 'account:update', 'user', { tenantId, metadata: { tenantMemberAdded: userId } });
  return c.json({ ok: true });
});

// [POST /:tenantId/members/by-email] Adds a member to the tenant by email. Owner only.
router.post('/:tenantId/members/by-email', async (c) => {
  const { client } = c.get('db');
  const audit = c.get('audit');
  const tenantId = c.req.param('tenantId');
  const r = await requireTenantPermission(c, tenantId, 'team:members:manage');
  if (!r) return c.json({ error: 'Forbidden' }, 403);

  const parsed = addMemberByEmailSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: 'Invalid request' }, 400); // unreachable: schema is infallible
  const { email } = parsed.data;
  const role = await resolveAssignableRole(client, tenantId, parsed.data.role);
  if (!role) return c.json({ error: 'Role not found' }, 404);
  if (role === 'owner' && r.role !== 'owner') return c.json({ error: 'Only owners can assign owner role' }, 403);
  if (!(await canDelegateRole(client, tenantId, r.access, role)))
    return c.json({ error: 'Cannot grant permissions or scopes you do not hold' }, 403);
  const [u] = await client<[Pick<UserRow, 'id'>?]>`SELECT id FROM users WHERE email = ${email} LIMIT 1`;
  if (!u) return c.json({ error: 'User not found' }, 404);
  await client`INSERT OR IGNORE INTO tenant_members ${client([{ tenantId, userId: u.id, role }])}`;

  broadcastMemberAdded(c, tenantId, r.sess.userId, u.id, role);

  await audit.log(r.sess.userId, 'account:update', 'user', { tenantId, metadata: { tenantMemberAdded: u.id } });
  return c.json({ ok: true });
});

// [DELETE /:tenantId/members/:userId] Removes a member from the tenant. Owner only.
router.delete('/:tenantId/members/:userId', async (c) => {
  const { client } = c.get('db');
  const audit = c.get('audit');
  const tenantId = c.req.param('tenantId');
  const userId = c.req.param('userId');
  const r = await requireTenantPermission(c, tenantId, 'team:members:manage');
  if (!r) return c.json({ error: 'Forbidden' }, 403);
  const [target] = await client<
    [Pick<MemberRow, 'role'>?]
  >`SELECT role FROM tenant_members WHERE tenantId = ${tenantId} AND userId = ${userId} LIMIT 1`;
  if (target?.role === 'owner') return c.json({ error: 'Owner cannot be removed' }, 400);
  if (String(userId) === String(r.sess.userId)) return c.json({ error: 'Cannot remove yourself' }, 400);

  await client`DELETE FROM tenant_members WHERE tenantId = ${tenantId} AND userId = ${userId}`;

  broadcastMemberRemoved(c, tenantId, r.sess.userId, userId);

  await audit.log(r.sess.userId, 'account:update', 'user', { tenantId, metadata: { tenantMemberRemoved: userId } });
  return c.json({ ok: true });
});

// [POST /:tenantId/transfer] Transfers ownership to a different user in the tenant.
router.post('/:tenantId/transfer', async (c) => {
  const { client } = c.get('db');
  const audit = c.get('audit');
  const ptero = c.get('ptero');
  const tenantId = c.req.param('tenantId');
  const r = await requireOwner(c, tenantId);
  if (!r) return c.json({ error: 'Forbidden' }, 403);

  const body: TransferOwnershipBody = await c.req.json().catch(() => ({}));
  const newOwnerUserId = String(body?.userId || '');
  if (!newOwnerUserId) return c.json({ error: 'userId is required' }, 400);
  if (newOwnerUserId === String(r.sess.userId)) return c.json({ error: 'Already owner' }, 400);

  const [targetMember] = await client<
    [Pick<MemberRow, 'role'>?]
  >`SELECT role FROM tenant_members WHERE tenantId = ${tenantId} AND userId = ${newOwnerUserId} LIMIT 1`;
  if (!targetMember) return c.json({ error: 'User must be a tenant member' }, 400);

  const [acct] = await client<
    [Pick<TenantPteroAccountRow, 'pteroUserId'>?]
  >`SELECT pteroUserId FROM tenant_ptero_accounts WHERE tenantId = ${tenantId} LIMIT 1`;
  const [newOwner] = await client<
    [Pick<UserRow, 'email'>?]
  >`SELECT email FROM users WHERE id = ${newOwnerUserId} LIMIT 1`;
  if (!newOwner?.email) return c.json({ error: 'User not found' }, 404);

  await client`UPDATE tenants SET ownerUserId = ${newOwnerUserId} WHERE id = ${tenantId}`;
  await client`UPDATE tenant_members SET role = 'user' WHERE tenantId = ${tenantId} AND userId = ${r.sess.userId}`;
  await client`UPDATE tenant_members SET role = 'owner' WHERE tenantId = ${tenantId} AND userId = ${newOwnerUserId}`;
  // Update ptero email to include new owner email
  const email = `${tenantId}.${newOwner.email}`;
  if (acct?.pteroUserId) {
    try {
      await ptero.updateUser(acct.pteroUserId, { email });
    } catch {}
    await client`UPDATE tenant_ptero_accounts SET email = ${email} WHERE tenantId = ${tenantId}`;
  }
  await audit.log(r.sess.userId, 'account:update', 'user', {
    tenantId,
    metadata: { tenantOwnerTransferredTo: newOwnerUserId },
  });
  return c.json({ ok: true });
});

export default router;
