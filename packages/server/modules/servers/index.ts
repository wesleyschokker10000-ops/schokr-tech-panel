import { syncTeamSnapshots, withSnapshotLock, deleteTeamSnapshot, type TeamSnapshot } from '../../lib/team-snapshots';
import { getTeamPackage, getTeamPlan, locationRequiresPlus } from '../../lib/plus';
import { requireFeature } from '../../lib/features';
import { recordServerActivity } from '../../lib/servers/activity';
/**
 * Servers Router
 * Tenant-scoped server lifecycle (list/create/delete) using Pterodactyl Application API.
 */
import { Hono } from 'hono';
import { PteroHttpError } from '../../lib/ptero/http';
import type { AppEnv } from '../../lib/hono-env';
import type { EggRecord } from '../../../types/index';
import type { ServerModuleContext } from '../../lib/modules';
import { remainingResources } from '../../lib/resources';
import { randomUUID } from 'node:crypto';
import { requireMember, requireServerPermission } from '../../lib/servers/auth';
import { createServerSchema } from '../../lib/servers/schemas';
import { getTenantServer } from '../../lib/servers/queries';
import type { TenantResourceRow, TenantServerRow } from '../../lib/servers/queries';
import { type TenantPermission } from '../../lib/tenants/rbac';
import { ensureTenantPteroUser } from '../../lib/tenants/pterodactyl';

/**
 * Row shape of the `eggs` table as read from the database. Matches
 * `EggRecord` except that the `environment` json column arrives either as a
 * JSON string (sqlite) or as the decoded object.
 */
type EggRow = Omit<EggRecord, 'environment'> & { environment: EggRecord['environment'] | string | null };

/** Aggregate row for the per-tenant resource usage query. */
interface TenantUsageAggregateRow {
  memoryMb: number | string;
  diskMb: number | string;
  cpuPercent: number | string;
  serverCount: number | string;
}

// Import route modules
import lifecycleRoutes from './routes/lifecycle';
import filesRoutes from './routes/files';
import backupsRoutes from './routes/backups';
import snapshotsRoutes from './routes/snapshots';
import networkRoutes from './routes/network';
import schedulesRoutes from './routes/schedules';
import startupRoutes from './routes/startup';
import settingsRoutes from './routes/settings';
import activityRoutes from './routes/activity';
import analyticsRoutes from './routes/analytics';
import addonsRoutes from './routes/addons';
import softwareRoutes from './routes/software';
import resourcesRoutes from './routes/resources';

const router = new Hono<AppEnv>();

function resolvePermissionForServerPath(method: string, path: string): TenantPermission | null {
  const normalizedMethod = method.toUpperCase();
  if (path === '/servers') {
    if (normalizedMethod === 'GET') return 'servers:view';
    if (normalizedMethod === 'POST') return 'servers:create';
    return null;
  }
  if (!path.startsWith('/servers/')) return null;
  const parts = path.split('/').filter(Boolean);
  // /servers/:id/*
  const section = parts[2] || '';
  if (normalizedMethod === 'DELETE' && parts.length === 2) return 'servers:delete';
  if (section === 'details' || section === 'lifecycle' || section === 'analytics') return 'servers:view';
  if (section === 'websocket') return 'servers:console';
  if (section === 'power') return 'servers:power';
  if (section === 'software') return normalizedMethod === 'GET' ? 'servers:view' : 'servers:startup';
  if (section === 'addons') return 'servers:files';
  if (section === 'files') return 'servers:files';
  if (section === 'backups') return 'servers:backups';
  if (section === 'snapshots') return 'servers:snapshots';
  if (section === 'schedules') return 'servers:schedules';
  if (section === 'startup') return 'servers:startup';
  if (section === 'network') return 'servers:network';
  if (section === 'resources') return 'servers:resources';
  if (section === 'settings') return 'servers:settings';
  if (section === 'activity') return 'servers:activity';
  // Default for unknown sections under a server route.
  return 'servers:view';
}

router.use('/:tenantId/servers/*', async (c, next) => {
  const tenantId = c.req.param('tenantId');
  const pathname = new URL(c.req.url).pathname;
  const marker = `/tenants/${tenantId}`;
  const path = pathname.includes(marker) ? pathname.slice(pathname.indexOf(marker) + marker.length) : pathname;
  const permission = resolvePermissionForServerPath(c.req.method, path);
  if (!permission) return c.json({ error: 'Forbidden' }, 403);
  // Mount pattern has no :id param, so extract the server id from the path: /servers/:id/*
  const parts = path.split('/').filter(Boolean);
  let serverId = parts[0] === 'servers' && parts[1] ? parts[1] : undefined;
  if (serverId) {
    try {
      serverId = decodeURIComponent(serverId);
    } catch {
      /* keep raw segment */
    }
  }
  const r = await requireServerPermission(c, tenantId, permission, { serverId });
  if (!r) return c.json({ error: 'Forbidden' }, 403);
  await next();
  if (
    serverId &&
    !(parts[2] === 'addons' && parts[3] === 'plan') &&
    ['POST', 'PATCH', 'PUT', 'DELETE'].includes(c.req.method) &&
    c.res.status >= 200 &&
    c.res.status < 300 &&
    parts.length > 2
  ) {
    const action = `server:${parts
      .slice(2)
      .filter((part) => !/^[0-9a-f-]{20,}$/i.test(part))
      .slice(0, 3)
      .join(':')}`;
    await recordServerActivity(c, tenantId, serverId, r.sess.userId, action);
  }
});

router.use('/:tenantId/servers', async (c, next) => {
  const tenantId = c.req.param('tenantId');
  const pathname = new URL(c.req.url).pathname;
  const marker = `/tenants/${tenantId}`;
  const path = pathname.includes(marker) ? pathname.slice(pathname.indexOf(marker) + marker.length) : pathname;
  const permission = resolvePermissionForServerPath(c.req.method, path);
  if (!permission) return c.json({ error: 'Forbidden' }, 403);
  const r = await requireServerPermission(c, tenantId, permission);
  if (!r) return c.json({ error: 'Forbidden' }, 403);
  await next();
});

export const manifest = {
  name: 'Servers',
  author: 'Schokr-Panel',
  targetVersion: '20.11.118',
  description: 'Tenant-scoped server management routes',
} as const;

// [GET /:tenantId/servers] Lists servers for the given tenant.
router.get('/:tenantId/servers', async (c) => {
  const { client } = c.get('db');
  const tenantId = c.req.param('tenantId');
  const r = await requireServerPermission(c, tenantId, 'servers:view');
  if (!r) return c.json({ error: 'Forbidden' }, 403);
  const rows = (await client`
    SELECT s.id, s.tenantId, s.pteroServerId, s.pteroIdentifier, s.name, s.eggId, s.dockerImage, s.memoryMb, s.diskMb, s.cpuPercent, s.locationId, s.createdAt,
      a.action AS lastAction, a.createdAt AS lastActionAt, u.id AS actorId, u.email AS actorEmail, u.username AS actorUsername, u.avatarUrl AS actorAvatarUrl
    FROM servers s
    LEFT JOIN server_activity a ON a.id = (SELECT id FROM server_activity WHERE serverId = s.id ORDER BY createdAt DESC, id DESC LIMIT 1)
    LEFT JOIN users u ON u.id = a.userId
    WHERE s.tenantId = ${tenantId}
    ORDER BY s.createdAt DESC
  `) as (TenantServerRow & {
    lastAction: string | null;
    lastActionAt: string | null;
    actorId: string | null;
    actorEmail: string | null;
    actorUsername: string | null;
    actorAvatarUrl: string | null;
  })[];
  const scoped =
    r.access.role === 'owner' || r.access.serverIds === '*'
      ? rows
      : rows.filter((server) => r.access.serverIds.includes(String(server.id)));
  return c.json({
    items: scoped.map(
      ({ lastAction, lastActionAt, actorId, actorEmail, actorUsername, actorAvatarUrl, ...server }) => ({
        ...server,
        lastActivity: lastActionAt
          ? {
              action: lastAction,
              createdAt: lastActionAt,
              actor: actorId
                ? { id: actorId, email: actorEmail, username: actorUsername, avatarUrl: actorAvatarUrl }
                : null,
            }
          : null,
      }),
    ),
  });
});

// This panel-only lookup remains available when node actions are locked.
router.get('/:tenantId/servers/:id/lifecycle', async (c) => {
  const { client } = c.get('db');
  const srv = await getTenantServer(client, c.req.param('tenantId'), c.req.param('id'));
  if (!srv) return c.json({ error: 'Server not found' }, 404);
  try {
    c.header('Cache-Control', 'no-store');
    return c.json(await c.get('ptero').getServerLifecycle(srv.pteroIdentifier));
  } catch (error) {
    console.error('[Server Lifecycle Load Error]:', error);
    return c.json({ error: 'Unable to check server availability. Please try again.' }, 502);
  }
});

// [GET /:tenantId/servers/:id/details] Server details including ip, node, location, description
router.get('/:tenantId/servers/:id/details', async (c) => {
  const { client } = c.get('db');
  const ptero = c.get('ptero');
  const cfg = c.get('config');
  const tenantId = c.req.param('tenantId');
  const r = await requireMember(c, tenantId);
  if (!r) return c.json({ error: 'Forbidden' }, 403);

  const id = c.req.param('id');
  const srv = await getTenantServer(client, tenantId, id);
  if (!srv) return c.json({ error: 'Server not found' }, 404);

  try {
    const [details, allocations] = await Promise.all([
      ptero.getServerDetails(srv.pteroServerId),
      ptero.listServerAllocations(srv.pteroIdentifier),
    ]);
    const primary = allocations.find((a) => a.isDefault) || allocations[0] || null;
    const ipHost = primary ? (primary.ipAlias && primary.ipAlias.trim() ? primary.ipAlias.trim() : primary.ip) : '';
    const ipPort = primary ? Number(primary.port) : null;
    const ipDisplay = ipHost && ipPort ? `${ipHost}:${ipPort}` : null;
    const loc = (cfg?.locations || []).find((l) => Number(l.id) === Number(srv.locationId)) || null;

    return c.json({
      id: srv.id,
      name: details.name || srv.name,
      description: details.description || '',
      ip: ipDisplay,
      network: {
        primary: primary ? { id: primary.id, host: ipHost, port: ipPort, isDefault: primary.isDefault } : null,
        count: allocations.length,
      },
      node: details.node,
      location: loc ? { id: Number(loc.id), slug: String(loc.slug), name: String(loc.name) } : null,
      sftp: { ...details.sftp, username: `tenant_${tenantId.slice(0, 8)}.${srv.pteroIdentifier}` },
    });
  } catch (e) {
    if (e instanceof PteroHttpError && e.status === 409) {
      return c.json({ error: 'The server is not ready yet. Please try again shortly.' }, 409);
    }
    console.error('[Server Details Load Error]:', e);
    return c.json({ error: 'Failed to load server details' }, 502);
  }
});

// [POST /:tenantId/servers] Creates a server in Pterodactyl and records it locally after resource checks.
router.post('/:tenantId/servers', async (c) => {
  const cfg = c.get('config');
  const ptero = c.get('ptero');
  const { client } = c.get('db');
  const tenantId = c.req.param('tenantId');
  const r = await requireMember(c, tenantId);
  if (!r) return c.json({ error: 'Forbidden' }, 403);

  const parsed = createServerSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? 'Invalid payload' }, 400);
  const { name, eggId, memoryMb, diskMb, cpuPercent, location } = parsed.data;

  const [tenant] = (await client`SELECT * FROM tenants WHERE id = ${tenantId} LIMIT 1`) as [TenantResourceRow];
  const pkg = await getTeamPackage(client, cfg, tenantId, tenant.packageId);
  const [agg] = (await client`
    SELECT
      COALESCE(SUM(memoryMb), 0) as memoryMb,
      COALESCE(SUM(diskMb), 0) as diskMb,
      COALESCE(SUM(cpuPercent), 0) as cpuPercent,
      COUNT(*) as serverCount
    FROM servers WHERE tenantId = ${tenantId}
  `) as [TenantUsageAggregateRow];
  const rem = remainingResources(
    pkg,
    {
      memoryMb: tenant.extraMemoryMb,
      diskMb: tenant.extraDiskMb,
      cpuPercent: tenant.extraCpuPercent,
      serverSlots: tenant.extraServerSlots,
    },
    {
      memoryMb: Number(agg.memoryMb),
      diskMb: Number(agg.diskMb),
      cpuPercent: Number(agg.cpuPercent),
      servers: Number(agg.serverCount),
    },
  );
  if (memoryMb > rem.memoryMb || diskMb > rem.diskMb || cpuPercent > rem.cpuPercent || rem.serverSlots < 1) {
    return c.json({ error: 'Insufficient resources' }, 400);
  }

  const loc = cfg.locations?.find((l) => l.slug === location || l.id === Number(location));
  if (!loc) return c.json({ error: 'Invalid location' }, 400);
  if ((await locationRequiresPlus(client, loc.id)) && !(await getTeamPlan(client, tenantId)).plus)
    return c.json({ error: 'Upgrade this team to Plus to use this location', code: 'PLUS_REQUIRED' }, 403);
  await requireFeature(client, 'serverCreation', String(loc.id));
  if (loc.lockedPackage && loc.lockedPackage !== tenant.packageId)
    return c.json({ error: 'Location locked to another package' }, 403);

  let acct: { pteroUserId: number };
  try {
    acct = await ensureTenantPteroUser(c, tenantId);
  } catch (e) {
    console.error('[Tenant Provisioning Error]:', e);
    const message = e instanceof Error ? e.message : 'Failed to provision tenant account';
    if (message.includes('Discord account must be linked')) {
      return c.json({ error: message }, 403);
    }
    return c.json({ error: 'Failed to provision tenant account' }, 502);
  }
  const [egg] =
    (await client`SELECT id, nestId, eggId, name, dockerImage, startup, environment FROM eggs WHERE eggId = ${eggId} LIMIT 1`) as [
      EggRow?,
    ];
  if (!egg) return c.json({ error: 'Unknown egg' }, 400);

  let environment: Record<string, string> = {};
  if (typeof egg.environment === 'string') {
    try {
      environment = JSON.parse(egg.environment) as Record<string, string>;
    } catch {
      environment = {};
    }
  } else {
    environment = egg.environment || {};
  }

  const serverSpec = {
    name,
    user: Number(acct.pteroUserId),
    egg: egg.eggId,
    docker_image: egg.dockerImage,
    startup: egg.startup,
    environment,
    limits: { memory: memoryMb, swap: -1, disk: diskMb, io: 500, cpu: cpuPercent },
    feature_limits: { databases: 0, backups: 6, allocations: 1 },
    deploy: { locations: [Number(loc.id)], dedicated_ip: false, port_range: [] },
  };

  try {
    const created = await ptero.createServer(serverSpec);
    const id = randomUUID();
    try {
      await client`INSERT INTO servers ${client([{ id, tenantId, pteroServerId: created.id, pteroIdentifier: created.identifier, name, eggId: egg.eggId, dockerImage: egg.dockerImage, memoryMb, diskMb, cpuPercent, locationId: Number(loc.id) }])}`;
    } catch (insertError) {
      try {
        await ptero.deleteServer(created.id);
      } catch (rollbackError) {
        console.error('[Server Creation Rollback Error]:', rollbackError);
      }
      throw insertError;
    }

    const sseBroadcaster = c.get('sseBroadcaster');
    if (sseBroadcaster) {
      sseBroadcaster.broadcast({
        type: 'server_created',
        tenantId,
        data: { id, pteroServerId: created.id, name, memoryMb, diskMb, cpuPercent },
        userId: r.sess.userId,
      });
    }

    await recordServerActivity(c, tenantId, id, r.sess.userId, 'server:create');
    return c.json({ id, pteroServerId: created.id, name });
  } catch (e) {
    console.error('[Server Creation Error]:', e);
    let errorMessage = 'Unknown error';

    if (e instanceof Error) {
      const match = e.message.match(/Ptero POST \/servers failed: \d+ - (.+)/);
      if (match) {
        try {
          const errorData = JSON.parse(match[1]) as { errors?: Array<{ detail?: string }> };
          if (errorData.errors && errorData.errors[0] && errorData.errors[0].detail) {
            errorMessage = errorData.errors[0].detail;
          } else {
            errorMessage = e.message;
          }
        } catch {
          errorMessage = e.message;
        }
      } else {
        errorMessage = e.message;
      }
    }

    return c.json({ error: errorMessage }, 502);
  }
});

// Provider tokens outlive application permissions; all console viewers use the authenticated stream.
router.get('/:tenantId/servers/:id/websocket', async (c) => {
  const access = await requireServerPermission(c, c.req.param('tenantId'), 'servers:console', {
    serverId: c.req.param('id'),
  });
  if (!access) return c.json({ error: 'Forbidden' }, 403);
  return c.json({ error: 'Refresh the console to use the current connection.' }, 410);
});

// [DELETE /:tenantId/servers/:id] Deletes a server in Pterodactyl and removes it locally.
router.delete('/:tenantId/servers/:id', async (c) => {
  const { client } = c.get('db');
  const audit = c.get('audit');
  const ptero = c.get('ptero');
  const tenantId = c.req.param('tenantId');
  const r = await requireMember(c, tenantId);
  if (!r) return c.json({ error: 'Forbidden' }, 403);
  const id = c.req.param('id');
  const srv = await getTenantServer(client, tenantId, id);
  if (!srv) return c.json({ ok: true });
  const body = await c.req.json().catch(() => ({}));
  if (body.keepSnapshots !== undefined && typeof body.keepSnapshots !== 'boolean')
    return c.json({ error: 'Invalid snapshot retention choice' }, 400);
  try {
    await withSnapshotLock(srv.id, async () => {
      await syncTeamSnapshots(client, ptero, srv, body.keepSnapshots !== false);
      const snapshots = await client<
        TeamSnapshot[]
      >`SELECT * FROM team_snapshots WHERE tenantId = ${tenantId} AND serverId = ${srv.id}`;
      if (body.keepSnapshots !== false && snapshots.some((snapshot) => snapshot.status === 'processing'))
        throw new Error('Wait for snapshots to finish before deleting this server');
      if (body.keepSnapshots === false)
        for (const snapshot of snapshots) await deleteTeamSnapshot(client, ptero, snapshot, true);
      if (
        body.keepSnapshots !== false &&
        snapshots.some((snapshot) => snapshot.status === 'completed' && !snapshot.objectKey)
      )
        throw new Error('Snapshots must finish archiving before deleting this server');
      await ptero.deleteServer(srv.pteroServerId);
    });
  } catch (e) {
    if (!(e instanceof PteroHttpError && e.status === 404)) {
      console.error('[Server Delete Error]:', e);
      return c.json(
        { error: 'The node could not delete this server. Your server record has been kept. Please try again.' },
        502,
      );
    }
  }
  await client.begin(async (handle) => {
    const tx = handle as typeof client;
    const removed = await tx`DELETE FROM servers WHERE id = ${id} AND tenantId = ${tenantId}`;
    if (Number(removed.count))
      await tx`UPDATE tenants SET availableAllocationSlots = availableAllocationSlots + ${Number(srv.extraAllocationSlots) || 0} WHERE id = ${tenantId}`;
  });

  const sseBroadcaster = c.get('sseBroadcaster');
  if (sseBroadcaster) {
    sseBroadcaster.broadcast({
      type: 'server_deleted',
      tenantId,
      data: { id, pteroServerId: srv.pteroServerId },
      userId: r.sess.userId,
    });
  }

  await audit.log(r.sess.userId, 'account:update', 'user', { tenantId, metadata: { serverDeleted: id } });
  return c.json({ ok: true });
});

// Mount all route modules
router.route('/', lifecycleRoutes);
router.route('/', filesRoutes);
router.route('/', backupsRoutes);
router.route('/', snapshotsRoutes);
router.route('/', networkRoutes);
router.route('/', schedulesRoutes);
router.route('/', startupRoutes);
router.route('/', settingsRoutes);
router.route('/', activityRoutes);
router.route('/', analyticsRoutes);
router.route('/', addonsRoutes);
router.route('/', softwareRoutes);
router.route('/', resourcesRoutes);

const mod = {
  manifest,
  register: ({ app }: ServerModuleContext) => {
    app.route('/tenants', router);
  },
};

export default mod;
