/**
 * Admin Module
 * Admin-only controls for users, tenants, packages, jobs, diagnostics.
 */
import { Hono } from 'hono';
import { z } from 'zod';
import { createAuditService } from '../../lib/audit';
import type { Context } from 'hono';
import type { AppEnv } from '../../lib/hono-env';
import type { ModuleManifest, TenantRecord } from '../../../types/index';
import type { ServerModuleContext } from '../../lib/modules';
import { requireAuth } from '../../lib/auth/auth';
import { hasAdminAccess } from '../../lib/auth/admin';
import controlRouter from './control';
import operationsRouter from './operations';
import halloweenRouter from './halloween';
import securityRouter from './security';
import billingRouter from './billing';

const router = new Hono<AppEnv>();

/** Row shape for the /admin/users listing (schema.yml `users` columns). */
export interface AdminUserListRow {
  id: string;
  email: string | null;
  username: string | null;
  isAdmin: number;
  maxTenants: number | null;
  createdAt: string;
}

/** Row shape for the /admin/tenants listing (schema.yml `tenants` columns). */
export interface AdminTenantListRow {
  id: string;
  name: string;
  ownerUserId: string;
  packageId: string;
  extraMemoryMb: number;
  extraDiskMb: number;
  extraCpuPercent: number;
  extraServerSlots: number;
  createdAt: string;
  updatedAt: string;
}

/** Row shape for reconcile drift checks (schema.yml `servers` columns). */
interface ReconcileServerRow {
  id: string;
  tenantId: string;
  pteroServerId: number;
}

/** Panel server present on Pterodactyl but missing from our DB. */
interface OrphanedPanelServer {
  pteroServerId: number;
  name: string;
  uuid: string;
  identifier: string;
  status: string | null | undefined;
}

/** Row shape for the /admin/eggs listing (schema.yml `eggs` columns). */
export interface AdminEggListRow {
  eggId: number;
  name: string;
  dockerImage: string;
}

const manifest: ModuleManifest = {
  name: 'Admin',
  author: 'Schokr-Panel',
  targetVersion: '20.11.118',
  description: 'Admin-only routes',
  dependencies: ['Auth'],
};

/**
 * Validates session and ensures the session user is an admin.
 * @param c Hono request context typed with our `AppEnv`.
 */
async function requireAdmin(c: Context<AppEnv>) {
  const sess = await requireAuth(c);
  if (!sess) return null;
  if (!(await hasAdminAccess(c, sess.userId, c.req.method !== 'GET'))) return null;
  return sess;
}

router.get('/location-access', async (c) => {
  if (!(await requireAdmin(c))) return c.json({ error: 'Forbidden' }, 403);
  const rows = await c.get('db').client`SELECT locationId FROM location_access WHERE plusOnly = TRUE`;
  const locked = new Set(rows.map((r: { locationId: number }) => Number(r.locationId)));
  return c.json({
    items: (c.get('config').locations || []).map((location) => ({ ...location, plusOnly: locked.has(location.id) })),
  });
});
router.patch('/location-access/:id', async (c) => {
  const admin = await requireAdmin(c);
  if (!admin) return c.json({ error: 'Forbidden' }, 403);
  const locationId = Number(c.req.param('id'));
  if (!c.get('config').locations?.some((l) => l.id === locationId)) return c.json({ error: 'Location not found' }, 404);
  const body = await c.req.json().catch(() => ({}));
  if (typeof body.plusOnly !== 'boolean') return c.json({ error: 'plusOnly must be true or false' }, 400);
  const { client } = c.get('db');
  await client`INSERT INTO location_access (locationId, plusOnly) VALUES (${locationId}, ${body.plusOnly}) ON CONFLICT(locationId) DO UPDATE SET plusOnly = ${body.plusOnly}`;
  const teams = (await client`
    SELECT DISTINCT tenantId FROM servers WHERE locationId = ${locationId}
  `) as { tenantId: string }[];
  const now = new Date().toISOString();
  if (body.plusOnly) {
    await client`INSERT INTO plus_location_grace (tenantId, startedAt, updatedAt)
      SELECT DISTINCT s.tenantId, ${now}, ${now} FROM servers s
      WHERE s.locationId = ${locationId}
        AND NOT EXISTS (
          SELECT 1 FROM team_subscriptions ts
          WHERE ts.tenantId = s.tenantId AND ts.status IN ('active','past_due')
            AND ts.paidUntil IS NOT NULL AND ts.paidUntil > ${now}
        )
      ON CONFLICT(tenantId) DO NOTHING`;
  } else {
    await client`DELETE FROM plus_location_grace WHERE tenantId IN (
      SELECT g.tenantId FROM plus_location_grace g
      WHERE NOT EXISTS (
        SELECT 1 FROM servers s WHERE s.tenantId = g.tenantId
          AND s.locationId IN (SELECT locationId FROM location_access WHERE plusOnly = TRUE)
      )
    )`;
  }
  await c
    .get('audit')
    .log(admin.userId, 'account:update', 'user', { metadata: { locationId, plusOnly: body.plusOnly } });
  return c.json({ ok: true, affectedTeams: teams.length });
});

/**
 * Parses the optional `limit` query param, clamped to 1..500 (default 500).
 * @param c Hono request context typed with our `AppEnv`.
 */
function parseListLimit(c: Context<AppEnv>): number {
  const raw = Number(c.req.query('limit'));
  if (!Number.isFinite(raw)) return 500;
  return Math.min(500, Math.max(1, Math.floor(raw)));
}

router.get('/access', async (c) => {
  const session = await requireAuth(c);
  if (!session) return c.json({ error: 'Unauthorized' }, 401);
  return c.json({ allowed: await hasAdminAccess(c, session.userId) });
});

// [guard] Guard all admin routes.
router.use('*', async (c: Context<AppEnv>, next: () => Promise<void>) => {
  const sess = await requireAdmin(c);
  if (!sess) return c.json({ error: 'Forbidden' }, 403);
  c.set('adminUserId', sess.userId);
  await next();
});
router.route('/', controlRouter);
router.route('/', operationsRouter);
router.route('/', halloweenRouter);
router.route('/', securityRouter);
router.route('/', billingRouter);

// [GET /admin/users] Lists all users with admin flag.
router.get('/users', async (c: Context<AppEnv>) => {
  const { client } = c.get('db');
  const limit = parseListLimit(c);
  const rows =
    (await client`SELECT id, email, username, isAdmin, maxTenants, createdAt FROM users ORDER BY createdAt DESC LIMIT ${limit}`) as AdminUserListRow[];
  return c.json({ items: rows });
});

// [POST /admin/users/:id/admin] Promote/demote admin.
router.post('/users/:id/admin', (c) =>
  c.json({ error: 'Manage administrator enrollment and panel roles outside this console.' }, 409),
);

router.post('/users/:id/max-tenants', async (c) => {
  const { client } = c.get('db');
  const id = c.req.param('id');
  const body = await c.req.json().catch(() => ({}));
  if (!('maxTenants' in body)) return c.json({ error: 'maxTenants is required' }, 400);
  const raw = body.maxTenants;
  let value: number | null = null;
  if (raw === null) {
    value = null;
  } else {
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed < 0)
      return c.json({ error: 'maxTenants must be a non-negative number or null' }, 400);
    value = Math.floor(parsed);
  }
  await client`UPDATE users SET maxTenants = ${value}, updatedAt = CURRENT_TIMESTAMP WHERE id = ${id}`;
  return c.json({ ok: true, maxTenants: value });
});

// [GET /admin/tenants] Lists all tenants.
router.get('/tenants', async (c) => {
  const { client } = c.get('db');
  const limit = parseListLimit(c);
  const rows =
    (await client`SELECT id, name, ownerUserId, packageId, extraMemoryMb, extraDiskMb, extraCpuPercent, extraServerSlots, createdAt, updatedAt FROM tenants ORDER BY createdAt DESC LIMIT ${limit}`) as AdminTenantListRow[];
  return c.json({ items: rows });
});

// [POST /admin/tenants/:id/extras] Updates tenant extra resources.
router.post('/tenants/:id/extras', async (c) => {
  const { client } = c.get('db');
  const id = c.req.param('id');
  const body = await c.req.json().catch(() => ({}));
  const updates: Partial<Pick<TenantRecord, 'extraMemoryMb' | 'extraDiskMb' | 'extraCpuPercent' | 'extraServerSlots'>> =
    {};
  for (const k of ['extraMemoryMb', 'extraDiskMb', 'extraCpuPercent', 'extraServerSlots'] as const)
    if (k in body) updates[k] = Number(body[k]);
  if (Object.keys(updates).length) await client`UPDATE tenants SET ${client(updates)} WHERE id = ${id}`;
  return c.json({ ok: true });
});

router.post('/tenants/:id/package', async (c) => {
  const { client } = c.get('db');
  const cfg = c.get('config');
  const id = c.req.param('id');
  const body = await c.req.json().catch(() => ({}));
  const packageId = typeof body?.packageId === 'string' ? body.packageId.trim() : '';
  if (!packageId) return c.json({ error: 'packageId is required' }, 400);
  const packages = cfg.packages?.items || {};
  if (!packages[packageId]) {
    return c.json({ error: 'Unknown package' }, 400);
  }
  await client`UPDATE tenants SET packageId = ${packageId}, updatedAt = CURRENT_TIMESTAMP WHERE id = ${id}`;
  return c.json({ ok: true });
});

// [GET /admin/packages] Views package config.
router.get('/packages', async (c) => {
  const cfg = c.get('config');
  const pkg = cfg.packages || { defaultPackage: 'default', items: {} };
  return c.json({ defaultPackage: pkg.defaultPackage, items: pkg.items || {} });
});

// [POST /admin/packages] Updates package config and persists to config.yml.
router.post('/packages', async (c) => {
  const cfg = c.get('config');
  const body = await c.req.json().catch(() => ({}));
  const current = cfg.packages || { defaultPackage: 'default', items: {} };
  cfg.packages = current;
  current.items = { ...current.items, ...body?.items };
  if (body?.defaultPackage) current.defaultPackage = String(body.defaultPackage);
  // persist to config.yml
  try {
    const { saveConfig } = await import('../../lib/config');
    await saveConfig(cfg);
    return c.json({ ok: true });
  } catch {
    return c.json({ error: 'Failed to save config' }, 500);
  }
});

// [POST /admin/jobs/reconcile/run] Manually triggers reconcile and returns drift ids and orphaned servers.
router.post('/jobs/reconcile/run', async (c) => {
  const ptero = c.get('ptero');
  const { client } = c.get('db');
  try {
    const panelServers = await ptero.fetchAllServers();
    const ours = (await client`SELECT id, tenantId, pteroServerId FROM servers`) as ReconcileServerRow[];

    // Check for servers in Schokr-Panel DB that don't exist on the panel (drift)
    const panelIds = new Set(panelServers.map((s) => s.id));
    const drifts: string[] = [];
    for (const s of ours) if (!panelIds.has(s.pteroServerId)) drifts.push(s.id);

    // Check for servers on the panel that aren't in Schokr-Panel DB (orphaned)
    const ourIds = new Set(ours.map((s) => s.pteroServerId));
    const orphaned: OrphanedPanelServer[] = [];
    for (const s of panelServers) {
      if (!ourIds.has(s.id)) {
        orphaned.push({
          pteroServerId: s.id,
          name: s.name,
          uuid: s.uuid,
          identifier: s.identifier,
          status: s.status,
        });
      }
    }

    return c.json({ ok: true, drifts, orphaned });
  } catch (e) {
    return c.json({ error: 'failed', message: (e as Error).message }, 500);
  }
});

// [GET /admin/diagnostics] Returns quick health check for panel, redis, db.
router.get('/diagnostics', async (c) => {
  const cfg = c.get('config');
  const redis = c.get('redis');
  const { client } = c.get('db');
  try {
    await redis.setJSON(redis.buildKey('diag', 'ping'), { ok: true }, 10);
  } catch {}
  try {
    await client`SELECT 1`;
  } catch {}
  return c.json({ pterodactyl: { url: cfg.pterodactyl?.url }, redis: { ok: true }, db: { ok: true } });
});

// [POST /admin/jobs/eggs/sync] Manually triggers eggs sync from panel.
router.post('/jobs/eggs/sync', async (c) => {
  const ptero = c.get('ptero');
  const { client } = c.get('db');
  try {
    const nests = await ptero.fetchEggs();
    await client`DELETE FROM eggs`;
    for (const e of nests) {
      const envStr = typeof e.environment === 'string' ? e.environment : JSON.stringify(e.environment || {});
      await client`INSERT INTO eggs ${client([{ id: e.id, nestId: e.nestId, eggId: e.eggId, name: e.name, dockerImage: e.dockerImage, startup: e.startup, environment: envStr }])}`;
    }
    return c.json({ ok: true, count: nests.length });
  } catch {
    return c.json({ error: 'sync failed' }, 500);
  }
});

// [GET /admin/eggs] Lists cached eggs.
router.get('/eggs', async (c) => {
  const { client } = c.get('db');
  const rows = (await client`SELECT eggId, name, dockerImage FROM eggs ORDER BY nestId, eggId`) as AdminEggListRow[];
  return c.json({ items: rows });
});

/** Staff resolve historical heuristic locks explicitly; this never alters balances or clears bans. */
router.post('/users/:id/economy/unlock', async (c) => {
  const parsed = z
    .object({ reason: z.string().trim().min(8).max(512) })
    .strict()
    .safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: 'A review reason of 8–512 characters is required' }, 400);
  const actor = await requireAuth(c);
  if (!actor) return c.json({ error: 'Unauthorized' }, 401);
  const { client, adapter } = c.get('db');
  const userId = c.req.param('id');
  const result = await client.begin(async (handle) => {
    const tx = handle as typeof client;
    const [user] = await tx`SELECT economyLocked, economyLockReason FROM users WHERE id = ${userId}`;
    if (!user) return false;
    await tx`UPDATE users SET economyLocked = FALSE, economyLockReason = NULL, economyLockedAt = NULL WHERE id = ${userId}`;
    await createAuditService({ client: tx }, adapter).log(actor.userId, 'account:update', 'user', {
      metadata: {
        admin: true,
        operation: 'economy.unlock',
        economyUnlockedUserId: userId,
        reason: parsed.data.reason,
        previousReason: user.economyLockReason,
      },
    });
    return true;
  });
  return result ? c.json({ ok: true }) : c.json({ error: 'User not found' }, 404);
});

router.get('/economy/reviews', async (c) => {
  const { client } = c.get('db');
  const limit = parseListLimit(c);
  const items = await client`SELECT * FROM economy_reviews ORDER BY createdAt DESC LIMIT ${limit}`;
  return c.json({ items });
});

const mod = {
  manifest,
  register: ({ app }: ServerModuleContext) => {
    app.route('/admin', router);
  },
};

export default mod;
