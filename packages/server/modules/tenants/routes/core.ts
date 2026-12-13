import { getTeamPackage } from '../../../lib/plus';
/**
 * Core tenant routes - list, create, delete, resources
 */
import { Hono } from 'hono';
import { z } from 'zod';
import { zodErrorResponse } from '../../auth/helpers';
import type { AppEnv } from '../../../lib/hono-env';
import { randomUUID } from 'node:crypto';
import { requireAuth } from '../../../lib/tenants/auth';
import { remainingResources, sumUsedResources } from '../../../lib/resources';
import { createTenantPteroUser } from '../../../lib/tenants/pterodactyl';
import { broadcastTenantCreated, broadcastTenantDeleted } from '../../../lib/tenants/sse';
import type {
  CountRow,
  ExistsRow,
  MemberRow,
  TenantPteroAccountRow,
  TenantRow,
  UserRow,
} from '../../../lib/tenants/types';

const router = new Hono<AppEnv>();

// [GET /tenants] Lists tenants for the current user.
router.get('/', async (c) => {
  const sess = await requireAuth(c);
  if (!sess) return c.json({ error: 'Unauthorized' }, 401);
  const { client } = c.get('db');
  const rows = await client<(TenantRow & Pick<MemberRow, 'role'>)[]>`
    SELECT t.*, tm.role
    FROM tenants t
    JOIN tenant_members tm ON tm.tenantId = t.id
    WHERE tm.userId = ${sess.userId}
    ORDER BY t.createdAt DESC
  `;
  return c.json({ items: rows });
});

// [POST /tenants] Creates a tenant and corresponding Pterodactyl user.
router.post('/', async (c) => {
  const cfg = c.get('config');
  const audit = c.get('audit');
  const { client } = c.get('db');
  const sess = await requireAuth(c);
  if (!sess) return c.json({ error: 'Unauthorized' }, 401);
  const parsed = z
    .object({
      name: z.string().trim().min(1).max(64).default('New Tenant'),
      packageId: z.string().min(1).max(64).optional(),
    })
    .strict()
    .safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json(zodErrorResponse(parsed.error), 400);
  const body = parsed.data;
  const name = String(body?.name || 'New Tenant').slice(0, 64);
  const packageId = cfg.packages?.defaultPackage || 'default';
  if (body.packageId !== undefined && body.packageId !== packageId) {
    return c.json({ error: 'Resource packages must be assigned by an administrator' }, 403);
  }

  const [userRow] = await client<
    [Pick<UserRow, 'maxTenants'>?]
  >`SELECT maxTenants FROM users WHERE id = ${sess.userId} LIMIT 1`;
  const configuredMax =
    userRow?.maxTenants === null || userRow?.maxTenants === undefined
      ? (cfg.packages?.maxTenantsDefault ?? 2)
      : Number(userRow.maxTenants);
  const maxTenants =
    Number.isFinite(configuredMax) && configuredMax >= 0 ? configuredMax : (cfg.packages?.maxTenantsDefault ?? 2);
  const [{ count }] = await client<
    [CountRow]
  >`SELECT COUNT(*) as count FROM tenants WHERE ownerUserId = ${sess.userId}`;
  if (Number(count) >= maxTenants) return c.json({ error: 'Tenant limit reached' }, 403);

  const id = randomUUID();
  await client`INSERT INTO tenants ${client([{ id, name, ownerUserId: sess.userId, packageId, extraMemoryMb: 0, extraDiskMb: 0, extraCpuPercent: 0, extraServerSlots: 0 }])}`;
  await client`INSERT INTO tenant_members ${client([{ tenantId: id, userId: sess.userId, role: 'owner' }])}`;

  // Create Pterodactyl user for tenant
  try {
    await createTenantPteroUser(c, id, sess.userId);
  } catch {
    await client`DELETE FROM tenants WHERE id = ${id}`;
    return c.json({ error: 'Pterodactyl unavailable. Try again later.' }, 502);
  }

  broadcastTenantCreated(c, id, sess.userId, { id, name, packageId, ownerUserId: sess.userId });
  await audit.log(sess.userId, 'account:update', 'user', { tenantId: id, metadata: { tenantCreated: id } });
  return c.json({ id, name, packageId });
});

// [GET /:tenantId/resources] Returns package, extra, used, and remaining resources for a tenant.
router.get('/:tenantId/resources', async (c) => {
  const cfg = c.get('config');
  const { client } = c.get('db');
  const sess = await requireAuth(c);
  if (!sess) return c.json({ error: 'Unauthorized' }, 401);
  const tenantId = c.req.param('tenantId');
  const [m] = await client<
    [ExistsRow?]
  >`SELECT 1 FROM tenant_members WHERE tenantId = ${tenantId} AND userId = ${sess.userId} LIMIT 1`;
  if (!m) return c.json({ error: 'Forbidden' }, 403);
  const [t] = await client<
    [
      Pick<
        TenantRow,
        | 'id'
        | 'name'
        | 'ownerUserId'
        | 'packageId'
        | 'extraMemoryMb'
        | 'extraDiskMb'
        | 'extraCpuPercent'
        | 'extraServerSlots'
        | 'createdAt'
        | 'updatedAt'
      >?,
    ]
  >`SELECT id, name, ownerUserId, packageId, extraMemoryMb, extraDiskMb, extraCpuPercent, extraServerSlots, createdAt, updatedAt FROM tenants WHERE id = ${tenantId} LIMIT 1`;
  if (!t) return c.json({ error: 'Not found' }, 404);
  const pkg = await getTeamPackage(client, cfg, tenantId, t.packageId);
  const current = await client<
    { memoryMb: number; diskMb: number; cpuPercent: number }[]
  >`SELECT memoryMb, diskMb, cpuPercent FROM servers WHERE tenantId = ${tenantId}`;
  const used = sumUsedResources(current);
  const rem = remainingResources(
    pkg,
    {
      memoryMb: t.extraMemoryMb,
      diskMb: t.extraDiskMb,
      cpuPercent: t.extraCpuPercent,
      serverSlots: t.extraServerSlots,
    },
    { memoryMb: used.memoryMb, diskMb: used.diskMb, cpuPercent: used.cpuPercent, servers: current.length },
  );
  return c.json({
    package: pkg,
    extra: {
      memoryMb: t.extraMemoryMb,
      diskMb: t.extraDiskMb,
      cpuPercent: t.extraCpuPercent,
      serverSlots: t.extraServerSlots,
    },
    used: { ...used, servers: current.length },
    remaining: rem,
  });
});

// [DELETE /:tenantId] Deletes tenant servers, Pterodactyl account, then tenant. Owner only.
router.delete('/:tenantId', async (c) => {
  const { client } = c.get('db');
  const audit = c.get('audit');
  const ptero = c.get('ptero');
  const sess = await requireAuth(c);
  if (!sess) return c.json({ error: 'Unauthorized' }, 401);
  const tenantId = c.req.param('tenantId');
  const [m] = await client<
    [Pick<MemberRow, 'role'>?]
  >`SELECT role FROM tenant_members WHERE tenantId = ${tenantId} AND userId = ${sess.userId} LIMIT 1`;
  if (!m || m.role !== 'owner') return c.json({ error: 'Forbidden' }, 403);
  // Load tenant details and enforce constraints
  const [tenantRow] = await client<
    [Pick<TenantRow, 'id' | 'name' | 'ownerUserId' | 'creditsCents'>?]
  >`SELECT id, name, ownerUserId, creditsCents FROM tenants WHERE id = ${tenantId} LIMIT 1`;
  if (!tenantRow) return c.json({ error: 'Not found' }, 404);
  // Prevent deleting the default team (created at signup) — identified by name 'Default' owned by current user
  if (String(tenantRow.name) === 'Default' && String(tenantRow.ownerUserId) === String(sess.userId)) {
    return c.json({ error: 'Cannot delete the default team' }, 400);
  }
  // Require no servers
  const servers = await client<
    { pteroServerId: number }[]
  >`SELECT pteroServerId FROM servers WHERE tenantId = ${tenantId}`;
  if (servers.length > 0) return c.json({ error: 'Remove all servers before deleting this team' }, 400);
  const [subscription] =
    await client`SELECT subscriptionId, status FROM team_subscriptions WHERE tenantId = ${tenantId}`;
  if (subscription?.subscriptionId && !['canceled', 'incomplete_expired'].includes(String(subscription.status)))
    return c.json({ error: 'End the team subscription before deleting this team.' }, 409);
  const [retained] = await client`SELECT 1 FROM team_snapshots WHERE tenantId = ${tenantId} LIMIT 1`;
  if (retained) return c.json({ error: 'Delete retained team snapshots before deleting this team.' }, 409);
  // Require zero credits
  const balance = Number(tenantRow.creditsCents) || 0;
  if (balance !== 0) return c.json({ error: 'Balance must be zero to delete this team' }, 400);
  // No servers to delete (enforced above), proceed with teardown
  const [acct] = await client<
    [Pick<TenantPteroAccountRow, 'pteroUserId'>?]
  >`SELECT pteroUserId FROM tenant_ptero_accounts WHERE tenantId = ${tenantId} LIMIT 1`;
  if (acct?.pteroUserId) {
    try {
      await ptero.deleteUser(acct.pteroUserId);
    } catch {}
  }
  await client`DELETE FROM tenants WHERE id = ${tenantId}`;

  broadcastTenantDeleted(c, tenantId, sess.userId);

  await audit.log(sess.userId, 'account:update', 'user', { tenantId, metadata: { tenantDeleted: tenantId } });
  return c.json({ ok: true });
});

export default router;
