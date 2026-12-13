import { Hono } from 'hono';
import { z } from 'zod';
import { MAX_BALANCE_CENTS } from '@heliactyl/economy';
import type { Context } from 'hono';
import type { AppEnv } from '../../lib/hono-env';
import { createAuditService } from '../../lib/audit';
import { changeWalletBalance, operationId, runEconomyOperation, WalletError } from '../../lib/wallet/service';
import { broadcastCreditsUpdated } from '../../lib/tenants/sse';
import { getTeamPackage } from '../../lib/plus';
import type { PteroServerAttributes } from '../../lib/ptero/types';
import { resolveAllocationAndLimits } from '../../lib/servers/queries';

// Mounted behind the shared Pterodactyl + console staff guard.
const router = new Hono<AppEnv>();
const reasonSchema = z.string().trim().min(8).max(512);
const resource = z.number().int().min(0).max(10_000_000);
const extrasSchema = z
  .object({
    extraMemoryMb: resource,
    extraDiskMb: resource,
    extraCpuPercent: resource,
    extraServerSlots: resource.max(10000),
    reason: reasonSchema,
  })
  .strict();
const creditsSchema = z
  .object({
    action: z.enum(['add', 'remove', 'set']),
    amountCents: z.number().int().min(0).max(MAX_BALANCE_CENTS),
    reason: reasonSchema,
  })
  .strict()
  .refine((v) => v.action === 'set' || v.amountCents > 0);
const suspensionSchema = z.object({ suspended: z.boolean(), reason: reasonSchema }).strict();
function paging(c: Context<AppEnv>) {
  const page = Math.max(1, Math.min(100000, Math.trunc(Number(c.req.query('page')) || 1)));
  return { page, offset: (page - 1) * 25, q: `%${(c.req.query('q') || '').trim().slice(0, 100).toLowerCase()}%` };
}
function parseMetadata(value: unknown) {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}
function actor(c: Context<AppEnv>) {
  return c.get('adminUserId');
}
function audit(c: Context<AppEnv>, metadata: Record<string, unknown>, tenantId?: string) {
  return c.get('audit').log(actor(c), 'account:update', 'user', { tenantId, metadata: { admin: true, ...metadata } });
}
router.onError((error, c) => {
  if (error instanceof WalletError) return c.json({ error: error.message }, error.status);
  console.error('[Admin control]', error);
  return c.json({ error: 'Unable to complete this admin action. Refresh the record before retrying.' }, 502);
});

router.get('/overview', async (c) => {
  const { client } = c.get('db');
  const [[users], [teams], [servers], [wallet], [revenue], recent] = await Promise.all([
    client`SELECT COUNT(*) AS total, SUM(CASE WHEN banned = TRUE THEN 1 ELSE 0 END) AS suspended, SUM(CASE WHEN economyLocked = TRUE THEN 1 ELSE 0 END) AS locked FROM users`,
    client`SELECT COUNT(*) AS total FROM tenants`,
    client`SELECT COUNT(*) AS total, COALESCE(SUM(memoryMb),0) AS memoryMb, COALESCE(SUM(diskMb),0) AS diskMb, COALESCE(SUM(cpuPercent),0) AS cpuPercent FROM servers`,
    client`SELECT COALESCE(SUM(creditsCents),0) AS creditsCents FROM tenants`,
    client`SELECT COALESCE(SUM(amountUsdCents),0) AS usdCents FROM billing_purchases WHERE status = 'paid'`,
    client`SELECT u.id, u.username, u.email, u.createdAt FROM users u ORDER BY createdAt DESC LIMIT 5`,
  ]);
  return c.json({ users, teams, servers, wallet, revenue, recent, updatedAt: new Date().toISOString() });
});
router.get('/analytics', async (c) => {
  const { client, adapter } = c.get('db');
  const days = [7, 30, 90].includes(Number(c.req.query('days'))) ? Number(c.req.query('days')) : 30;
  const start = new Date();
  start.setUTCHours(0, 0, 0, 0);
  start.setUTCDate(start.getUTCDate() - days + 1);
  const since = start.toISOString().slice(0, 10);
  // Identifiers and expressions are constants; the date remains a bound parameter.
  const date = adapter === 'mysql' ? 'SUBSTRING(`createdAt`,1,10)' : 'SUBSTR(CAST("createdAt" AS TEXT),1,10)';
  const column = adapter === 'mysql' ? '`createdAt`' : '"createdAt"';
  const param = adapter === 'postgres' ? '$1' : '?';
  const [registrations, servers, economy, purchases] = await Promise.all([
    client.unsafe(`SELECT ${date} AS day, COUNT(*) AS value FROM users WHERE ${column} >= ${param} GROUP BY ${date}`, [
      since,
    ]),
    client.unsafe(
      `SELECT ${date} AS day, COUNT(*) AS value FROM servers WHERE ${column} >= ${param} GROUP BY ${date}`,
      [since],
    ),
    client.unsafe(
      `SELECT ${date} AS day, SUM(CASE WHEN "amountCents" > 0 THEN "amountCents" ELSE 0 END) AS earned, SUM(CASE WHEN "amountCents" < 0 THEN -"amountCents" ELSE 0 END) AS spent FROM wallet_transactions WHERE ${column} >= ${param} AND type <> 'pocket_transfer' AND source NOT IN ('transfer','transfer_reversal') GROUP BY ${date}`.replaceAll(
        '"',
        adapter === 'mysql' ? '`' : '"',
      ),
      [since],
    ),
    client.unsafe(
      `SELECT ${date} AS day, SUM("amountUsdCents") AS value FROM billing_purchases WHERE ${column} >= ${param} AND status = 'paid' GROUP BY ${date}`.replaceAll(
        '"',
        adapter === 'mysql' ? '`' : '"',
      ),
      [since],
    ),
  ]);
  const points = Array.from({ length: days }, (_, i) => {
    const day = new Date(start.getTime() + i * 86400000).toISOString().slice(0, 10);
    const find = (rows: Array<Record<string, unknown>>, key = 'value') =>
      Number(rows.find((r) => r.day === day)?.[key] || 0);
    return {
      day,
      users: find(registrations),
      servers: find(servers),
      earnedCents: find(economy, 'earned'),
      spentCents: find(economy, 'spent'),
      revenueCents: find(purchases),
    };
  });
  return c.json({
    points,
    days,
    note: 'Registrations and server creations reflect records currently retained in the app. Credit transfers and pocket movements are excluded from economy totals.',
  });
});
router.get('/directory/users', async (c) => {
  const { client } = c.get('db');
  const { page, offset, q } = paging(c);
  const queryId = z.uuid().safeParse(c.req.query('q')?.trim());
  const id = queryId.success ? queryId.data : '00000000-0000-0000-0000-000000000000';
  const [items, [count]] = await Promise.all([
    client`SELECT u.id,u.email,u.username,u.avatarUrl,u.createdAt,u.banned,u.bannedReason,u.economyLocked,u.isAdmin,
      (SELECT COUNT(*) FROM tenants t WHERE t.ownerUserId=u.id) AS teams,
      (SELECT COUNT(*) FROM servers s JOIN tenants t ON t.id=s.tenantId WHERE t.ownerUserId=u.id) AS servers,
      (SELECT COALESCE(SUM(t.creditsCents),0) FROM tenants t WHERE t.ownerUserId=u.id) AS creditsCents
      FROM users u WHERE LOWER(COALESCE(u.email,'')) LIKE ${q} OR LOWER(COALESCE(u.username,'')) LIKE ${q} OR u.id=${id} OR COALESCE(u.discordId,'') LIKE ${q} ORDER BY u.createdAt DESC,u.id LIMIT 25 OFFSET ${offset}`,
    client`SELECT COUNT(*) AS total FROM users WHERE LOWER(COALESCE(email,'')) LIKE ${q} OR LOWER(COALESCE(username,'')) LIKE ${q} OR id=${id} OR COALESCE(discordId,'') LIKE ${q}`,
  ]);
  return c.json({ items, total: Number(count.total), page });
});
router.get('/directory/users/:id', async (c) => {
  const { client } = c.get('db');
  const id = c.req.param('id');
  const [user] =
    await client`SELECT id,email,username,avatarUrl,createdAt,banned,bannedReason,economyLocked,economyLockReason,isAdmin,maxTenants FROM users WHERE id=${id}`;
  if (!user) return c.json({ error: 'User not found' }, 404);
  const [teams, servers] = await Promise.all([
    client`SELECT t.*,(SELECT COUNT(*) FROM servers s WHERE s.tenantId=t.id) AS servers FROM tenants t WHERE ownerUserId=${id} ORDER BY createdAt`,
    client`SELECT s.id,s.name,s.tenantId,s.memoryMb,s.diskMb,s.cpuPercent,s.pteroIdentifier FROM servers s JOIN tenants t ON t.id=s.tenantId WHERE t.ownerUserId=${id} ORDER BY s.createdAt DESC`,
  ]);
  // Explicit projection prevents billing customer IDs / provider secrets leaking to the browser.
  return c.json({
    user,
    teams: teams.map((t: Record<string, unknown>) => ({
      id: t.id,
      name: t.name,
      packageId: t.packageId,
      creditsCents: t.creditsCents,
      extraMemoryMb: t.extraMemoryMb,
      extraDiskMb: t.extraDiskMb,
      extraCpuPercent: t.extraCpuPercent,
      extraServerSlots: t.extraServerSlots,
      servers: t.servers,
      base: c.get('config').packages?.items?.[String(t.packageId)] ?? null,
    })),
    servers,
  });
});
router.post('/directory/users/:id/suspension', async (c) => {
  const parsed = suspensionSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success)
    return c.json({ error: 'Choose a suspension state and provide a reason of 8–512 characters.' }, 400);
  const id = c.req.param('id');
  const { client, adapter } = c.get('db');
  if (id === actor(c)) return c.json({ error: 'You cannot suspend your own account.' }, 400);
  const result = await client.begin(async (handle) => {
    const tx = handle as typeof client;
    const [user] = await tx`SELECT banned,isAdmin FROM users WHERE id=${id}`;
    if (!user) throw new WalletError('User not found', 404);
    if (user.isAdmin) throw new WalletError('Staff accounts must be managed outside this panel.', 403);
    const { suspended, reason } = parsed.data;
    await tx`UPDATE users SET banned=${suspended},bannedReason=${suspended ? reason : null},bannedAt=${suspended ? new Date().toISOString() : null},updatedAt=${new Date().toISOString()} WHERE id=${id}`;
    if (suspended) await tx`DELETE FROM user_sessions WHERE userId=${id}`;
    await createAuditService({ client: tx }, adapter).log(actor(c), 'account:update', 'user', {
      metadata: {
        admin: true,
        operation: 'account.suspension',
        targetUserId: id,
        before: !!user.banned,
        after: suspended,
        reason,
      },
    });
    return { ok: true };
  });
  return c.json(result);
});
router.post('/directory/teams/:id/credits', async (c) => {
  const parsed = creditsSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'Enter a valid credit amount and a reason of 8–512 characters.' }, 400);
  const { client, adapter } = c.get('db');
  const tenantId = c.req.param('id');
  const body = parsed.data;
  const id = operationId(`admin:${actor(c)}:credits:${tenantId}`, c.req.header('idempotency-key'));
  const result = await runEconomyOperation(client, id, body, async (tx) => {
    await tx`UPDATE tenants SET updatedAt=updatedAt WHERE id=${tenantId}`;
    const [team] = await tx`SELECT creditsCents FROM tenants WHERE id=${tenantId}`;
    if (!team) throw new WalletError('Team not found', 404);
    const before = Number(team.creditsCents);
    const delta =
      body.action === 'set'
        ? body.amountCents - before
        : body.action === 'remove'
          ? -body.amountCents
          : body.amountCents;
    const changed = await changeWalletBalance(tx, {
      tenantId,
      amountCents: delta,
      source: 'admin',
      description: body.reason,
      operationId: id,
    });
    await createAuditService({ client: tx }, adapter).log(actor(c), 'account:update', 'user', {
      tenantId,
      metadata: {
        admin: true,
        operation: 'credits.adjustment',
        before,
        after: changed.balanceCents,
        reason: body.reason,
        transactionId: changed.transactionId,
      },
    });
    return changed;
  });
  broadcastCreditsUpdated(c, tenantId, result.balanceCents);
  return c.json(result);
});
router.post('/directory/teams/:id/resources', async (c) => {
  const parsed = extrasSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success)
    return c.json({ error: 'Use whole, non-negative resource amounts and a reason of 8–512 characters.' }, 400);
  const { client, adapter } = c.get('db');
  const tenantId = c.req.param('id');
  await client.begin(async (handle) => {
    const tx = handle as typeof client;
    await tx`UPDATE tenants SET updatedAt=updatedAt WHERE id=${tenantId}`;
    const [team] = await tx`SELECT * FROM tenants WHERE id=${tenantId}`;
    if (!team) throw new WalletError('Team not found', 404);
    const pkg = await getTeamPackage(tx, c.get('config'), tenantId, String(team.packageId));
    const [used] =
      await tx`SELECT COALESCE(SUM(memoryMb),0) AS memoryMb,COALESCE(SUM(diskMb),0) AS diskMb,COALESCE(SUM(cpuPercent),0) AS cpuPercent,COUNT(*) AS servers FROM servers WHERE tenantId=${tenantId}`;
    const { reason, ...extras } = parsed.data;
    if (
      pkg.memoryMb + extras.extraMemoryMb < Number(used.memoryMb) ||
      pkg.diskMb + extras.extraDiskMb < Number(used.diskMb) ||
      pkg.cpuPercent + extras.extraCpuPercent < Number(used.cpuPercent) ||
      pkg.serverSlots + extras.extraServerSlots < Number(used.servers)
    )
      throw new WalletError('The resource pool cannot be reduced below its current server allocations.');
    await tx`UPDATE tenants SET ${tx(extras)},updatedAt=${new Date().toISOString()} WHERE id=${tenantId}`;
    const before = Object.fromEntries(Object.keys(extras).map((key) => [key, team[key]]));
    await createAuditService({ client: tx }, adapter).log(actor(c), 'account:update', 'user', {
      tenantId,
      metadata: { admin: true, operation: 'resources.adjustment', before, after: extras, reason },
    });
  });
  c.get('sseBroadcaster')?.broadcast({ type: 'resources_updated', tenantId, data: { tenantId } });
  return c.json({ ok: true });
});
router.get('/directory/servers', async (c) => {
  const { client } = c.get('db');
  const { page, offset, q } = paging(c);
  const [items, [count]] = await Promise.all([
    client`SELECT s.id,s.name,s.pteroServerId,s.pteroIdentifier,s.tenantId,s.memoryMb,s.diskMb,s.cpuPercent,s.locationId,s.createdAt,t.name AS teamName,u.username AS owner,u.id AS ownerId FROM servers s JOIN tenants t ON t.id=s.tenantId JOIN users u ON u.id=t.ownerUserId WHERE LOWER(s.name) LIKE ${q} OR LOWER(COALESCE(u.username,'')) LIKE ${q} ORDER BY s.createdAt DESC,s.id LIMIT 25 OFFSET ${offset}`,
    client`SELECT COUNT(*) AS total FROM servers s JOIN tenants t ON t.id=s.tenantId JOIN users u ON u.id=t.ownerUserId WHERE LOWER(s.name) LIKE ${q} OR LOWER(COALESCE(u.username,'')) LIKE ${q}`,
  ]);
  let panelAvailable = true;
  const statuses: Record<number, string> = {};
  try {
    for (const s of await c.get('ptero').fetchAllServers())
      statuses[s.id] = s.suspended ? 'suspended' : s.status || 'ready';
  } catch {
    panelAvailable = false;
  }
  return c.json({
    items: items.map((s: Record<string, unknown>) => ({
      ...s,
      status: panelAvailable ? (statuses[Number(s.pteroServerId)] ?? 'missing') : 'unavailable',
    })),
    total: Number(count.total),
    page,
    panelAvailable,
  });
});
router.post('/directory/servers/:id/suspension', async (c) => {
  const parsed = suspensionSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success)
    return c.json({ error: 'Choose a suspension state and provide a reason of 8–512 characters.' }, 400);
  const { client } = c.get('db');
  const [s] = await client`SELECT id,tenantId,pteroServerId FROM servers WHERE id=${c.req.param('id')}`;
  if (!s) return c.json({ error: 'Server not found' }, 404);
  await audit(
    c,
    { operation: 'server.suspension.requested', targetServerId: s.id, ...parsed.data },
    String(s.tenantId),
  );
  await c.get('ptero').setServerSuspended(Number(s.pteroServerId), parsed.data.suspended);
  await audit(
    c,
    { operation: 'server.suspension.completed', targetServerId: s.id, ...parsed.data },
    String(s.tenantId),
  );
  return c.json({ ok: true });
});
router.post('/directory/servers/:id/resources', async (c) => {
  const schema = z
    .object({ memoryMb: resource.min(1), diskMb: resource.min(1), cpuPercent: resource.min(1), reason: reasonSchema })
    .strict();
  const parsed = schema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'Enter valid, positive whole-number limits and a reason.' }, 400);
  const { client } = c.get('db');
  const [s] = await client`SELECT * FROM servers WHERE id=${c.req.param('id')}`;
  if (!s) return c.json({ error: 'Server not found' }, 404);
  const ptero = c.get('ptero');
  const [team] = await client`SELECT * FROM tenants WHERE id=${s.tenantId}`;
  const pkg = await getTeamPackage(client, c.get('config'), String(s.tenantId), String(team.packageId));
  const [used] =
    await client`SELECT COALESCE(SUM(memoryMb),0) AS memoryMb,COALESCE(SUM(diskMb),0) AS diskMb,COALESCE(SUM(cpuPercent),0) AS cpuPercent FROM servers WHERE tenantId=${s.tenantId} AND id<>${s.id}`;
  const body = parsed.data;
  if (
    body.memoryMb + Number(used.memoryMb) > pkg.memoryMb + Number(team.extraMemoryMb) ||
    body.diskMb + Number(used.diskMb) > pkg.diskMb + Number(team.extraDiskMb) ||
    body.cpuPercent + Number(used.cpuPercent) > pkg.cpuPercent + Number(team.extraCpuPercent)
  )
    return c.json({ error: 'Increase the team resource pool before allocating these server limits.' }, 409);
  const limits = await resolveAllocationAndLimits(ptero, {
    pteroServerId: Number(s.pteroServerId),
    pteroIdentifier: String(s.pteroIdentifier),
  });
  if (!limits.allocationId) return c.json({ error: 'Unable to resolve the primary allocation.' }, 502);
  await audit(
    c,
    {
      operation: 'server.resources.requested',
      targetServerId: s.id,
      before: { memoryMb: s.memoryMb, diskMb: s.diskMb, cpuPercent: s.cpuPercent },
      after: body,
    },
    String(s.tenantId),
  );
  const details = await ptero.getServerDetails(Number(s.pteroServerId));
  const existing = (details.raw as { attributes?: PteroServerAttributes }).attributes?.limits;
  if (!existing) return c.json({ error: 'Unable to read current server limits.' }, 502);
  await ptero.updateServerBuild(Number(s.pteroServerId), {
    swap: existing.swap,
    io: existing.io,
    threads: existing.threads,
    allocation: limits.allocationId,
    memory: body.memoryMb,
    disk: body.diskMb,
    cpu: body.cpuPercent,
    feature_limits: limits.featureLimits,
  });
  await client`UPDATE servers SET memoryMb=${body.memoryMb},diskMb=${body.diskMb},cpuPercent=${body.cpuPercent} WHERE id=${s.id}`;
  await audit(c, { operation: 'server.resources.completed', targetServerId: s.id, after: body }, String(s.tenantId));
  return c.json({ ok: true });
});
router.get('/infrastructure', async (c) => {
  const nodes = await c.get('ptero').listNodes();
  const items = await Promise.all(
    nodes.map(async (n) => {
      let stats: unknown = null;
      let available = false;
      try {
        const res = await fetch(`https://${n.fqdn}:${n.daemonListen}/api/stats`, {
          signal: AbortSignal.timeout(4000),
          redirect: 'error',
        });
        if (res.ok) {
          stats = await res.json();
          available = true;
        }
      } catch {}
      return {
        id: n.id,
        name: n.name,
        fqdn: n.fqdn,
        memory: n.memory,
        disk: n.disk,
        maintenanceMode: n.maintenanceMode,
        available,
        stats,
      };
    }),
  );
  return c.json({ items });
});
router.get('/activity', async (c) => {
  const { client } = c.get('db');
  const { page, offset } = paging(c);
  const [items, [count]] = await Promise.all([
    client`SELECT a.id,a.action,a.createdAt,a.metadata,a.tenantId,u.username AS actor FROM audit_logs a LEFT JOIN users u ON u.id=a.userId ORDER BY a.createdAt DESC,a.id LIMIT 25 OFFSET ${offset}`,
    client`SELECT COUNT(*) AS total FROM audit_logs`,
  ]);
  return c.json({
    items: items.map((a: Record<string, unknown>) => ({
      ...a,
      metadata: parseMetadata(a.metadata),
    })),
    total: Number(count.total),
    page,
  });
});
export default router;
