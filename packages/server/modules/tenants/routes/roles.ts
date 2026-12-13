import { zodErrorResponse } from '../../../lib/schemas';
import { Hono } from 'hono';
import { randomUUID } from 'node:crypto';
import type { AppEnv } from '../../../lib/hono-env';
import { requireMember, requireOwner, requireTenantPermission } from '../../../lib/tenants/auth';
import { canDelegateRole, parseRoleRef, resolveTenantAccess } from '../../../lib/tenants/rbac';
import { createRoleSchema, setMemberRoleSchema, updateRoleSchema } from '../../../lib/tenants/schemas';
import { broadcastMemberRoleUpdated } from '../../../lib/tenants/sse';
import type { MemberRow, RoleRow } from '../../../lib/tenants/types';

const router = new Hono<AppEnv>();

router.get('/:tenantId/access', async (c) => {
  const tenantId = c.req.param('tenantId');
  const r = await requireMember(c, tenantId);
  if (!r) return c.json({ error: 'Forbidden' }, 403);
  return c.json({
    role: r.access.role,
    roleName: r.access.roleName,
    customRoleId: r.access.customRoleId,
    permissions: r.access.permissions,
    serverIds: r.access.serverIds === '*' ? ['*'] : r.access.serverIds,
    dashboardSections: r.access.dashboardSections === '*' ? ['*'] : r.access.dashboardSections,
  });
});

router.get('/:tenantId/roles', async (c) => {
  const { client } = c.get('db');
  const tenantId = c.req.param('tenantId');
  const r = await requireMember(c, tenantId);
  if (!r) return c.json({ error: 'Forbidden' }, 403);
  const rows = await client<RoleRow[]>`
    SELECT id, tenantId, name, description, permissions, serverIds, dashboardSections, createdAt, updatedAt
    FROM tenant_roles
    WHERE tenantId = ${tenantId}
    ORDER BY createdAt DESC
  `;
  return c.json({ items: rows });
});

router.post('/:tenantId/roles', async (c) => {
  const { client } = c.get('db');
  const tenantId = c.req.param('tenantId');
  const r = await requireOwner(c, tenantId);
  if (!r) return c.json({ error: 'Forbidden' }, 403);
  const parsed = createRoleSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json(zodErrorResponse(parsed.error), 400);
  const { name, description, permissions, serverIds, dashboardSections } = parsed.data;
  const id = randomUUID();
  await client`INSERT INTO tenant_roles ${client([
    {
      id,
      tenantId,
      name,
      description: description || null,
      permissions: JSON.stringify(permissions),
      serverIds: JSON.stringify(serverIds),
      dashboardSections: JSON.stringify(dashboardSections),
    },
  ])}`;
  const [created] = await client<
    [RoleRow?]
  >`SELECT id, tenantId, name, description, permissions, serverIds, dashboardSections, createdAt, updatedAt FROM tenant_roles WHERE id = ${id} LIMIT 1`;
  return c.json(created);
});

router.patch('/:tenantId/roles/:roleId', async (c) => {
  const { client } = c.get('db');
  const tenantId = c.req.param('tenantId');
  const roleId = c.req.param('roleId');
  const r = await requireOwner(c, tenantId);
  if (!r) return c.json({ error: 'Forbidden' }, 403);
  const [existing] = await client<
    [Pick<RoleRow, 'id'>?]
  >`SELECT id FROM tenant_roles WHERE id = ${roleId} AND tenantId = ${tenantId} LIMIT 1`;
  if (!existing) return c.json({ error: 'Role not found' }, 404);
  const parsed = updateRoleSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json(zodErrorResponse(parsed.error), 400);
  const updates: Record<string, unknown> = {};
  if (parsed.data.name !== undefined) updates.name = parsed.data.name;
  if (parsed.data.description !== undefined) updates.description = parsed.data.description;
  if (parsed.data.permissions !== undefined) updates.permissions = parsed.data.permissions;
  if (parsed.data.serverIds !== undefined) updates.serverIds = parsed.data.serverIds;
  if (parsed.data.dashboardSections !== undefined) updates.dashboardSections = parsed.data.dashboardSections;
  updates.updatedAt = new Date().toISOString();
  await client`UPDATE tenant_roles SET ${client(updates)} WHERE id = ${roleId} AND tenantId = ${tenantId}`;
  const [updated] = await client<
    [RoleRow?]
  >`SELECT id, tenantId, name, description, permissions, serverIds, dashboardSections, createdAt, updatedAt FROM tenant_roles WHERE id = ${roleId} LIMIT 1`;
  return c.json(updated);
});

router.delete('/:tenantId/roles/:roleId', async (c) => {
  const { client } = c.get('db');
  const tenantId = c.req.param('tenantId');
  const roleId = c.req.param('roleId');
  const r = await requireOwner(c, tenantId);
  if (!r) return c.json({ error: 'Forbidden' }, 403);
  await client`DELETE FROM tenant_roles WHERE id = ${roleId} AND tenantId = ${tenantId}`;
  // Keep the role reference: a deleted role grants no permissions until an owner reassigns it.
  return c.json({ ok: true });
});

router.patch('/:tenantId/members/:userId/role', async (c) => {
  const { client } = c.get('db');
  const tenantId = c.req.param('tenantId');
  const userId = c.req.param('userId');
  const r = await requireTenantPermission(c, tenantId, 'team:members:manage');
  if (!r) return c.json({ error: 'Forbidden' }, 403);
  const parsed = setMemberRoleSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json(zodErrorResponse(parsed.error), 400);
  const nextRole = parsed.data.role;

  const [targetMember] = await client<
    [Pick<MemberRow, 'role'>?]
  >`SELECT role FROM tenant_members WHERE tenantId = ${tenantId} AND userId = ${userId} LIMIT 1`;
  if (!targetMember) return c.json({ error: 'Member not found' }, 404);
  const actorIsOwner = r.role === 'owner';
  if (targetMember.role === 'owner' && !actorIsOwner) {
    return c.json({ error: 'Only owners can edit owner role assignments' }, 403);
  }
  if (nextRole === 'owner' && !actorIsOwner) {
    return c.json({ error: 'Only owners can assign owner role' }, 403);
  }
  if (userId === r.sess.userId && targetMember.role === 'owner' && nextRole !== 'owner') {
    return c.json({ error: 'Owner cannot remove their own owner role' }, 400);
  }

  const desiredRole =
    nextRole === 'owner' || nextRole === 'user' ? nextRole : `role:${parseRoleRef(nextRole) || nextRole}`;
  if (!(await canDelegateRole(client, tenantId, r.access, desiredRole)))
    return c.json({ error: 'Cannot grant permissions or scopes you do not hold' }, 403);

  let storedRole = nextRole;
  if (nextRole === 'owner' || nextRole === 'user') {
    await client`UPDATE tenant_members SET role = ${nextRole} WHERE tenantId = ${tenantId} AND userId = ${userId}`;
  } else {
    const customRoleId = parseRoleRef(nextRole) || nextRole;
    const [role] = await client<
      [Pick<RoleRow, 'id'>?]
    >`SELECT id FROM tenant_roles WHERE id = ${customRoleId} AND tenantId = ${tenantId} LIMIT 1`;
    if (!role) return c.json({ error: 'Custom role not found' }, 404);
    storedRole = `role:${customRoleId}`;
    await client`UPDATE tenant_members SET role = ${storedRole} WHERE tenantId = ${tenantId} AND userId = ${userId}`;
  }

  broadcastMemberRoleUpdated(c, tenantId, r.sess.userId, userId, storedRole);

  const access = await resolveTenantAccess(c, tenantId, userId);
  return c.json({
    ok: true,
    role: access?.role || 'user',
    roleName: access?.roleName || 'Member',
    customRoleId: access?.customRoleId || null,
  });
});

export default router;
