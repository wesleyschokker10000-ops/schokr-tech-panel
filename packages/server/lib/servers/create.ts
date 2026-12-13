import type { Context } from 'hono';
import { randomUUID } from 'node:crypto';
import type { AppEnv } from '../hono-env';
import { getTeamPackage, getTeamPlan, locationRequiresPlus } from '../plus';
import { requireFeature } from '../features';
import { ensureTenantPteroUser } from '../tenants/pterodactyl';
import { remainingResources } from '../resources';
import { recordServerActivity } from './activity';
import type { TenantResourceRow } from './queries';

export interface CreateTenantServerInput {
  tenantId: string;
  actorUserId: string;
  name: string;
  eggId: number;
  memoryMb: number;
  diskMb: number;
  cpuPercent: number;
  location: string | number;
}

export type CreateTenantServerResult =
  | { ok: true; id: string; pteroServerId: number; name: string }
  | { ok: false; status: 400 | 403 | 409 | 502; error: string; code?: string };

interface EggRow {
  eggId: number;
  dockerImage: string;
  startup: string;
  environment: Record<string, string> | string | null;
}

interface UsageRow {
  memoryMb: number | string;
  diskMb: number | string;
  cpuPercent: number | string;
  serverCount: number | string;
}

/**
 * Shared server creation used by the public create route and cohort rollout.
 * Performs resource, location, egg, provider and rollback handling; the caller
 * owns authentication and request validation.
 */
export async function createTenantServer(
  c: Context<AppEnv>,
  input: CreateTenantServerInput,
): Promise<CreateTenantServerResult> {
  const cfg = c.get('config');
  const ptero = c.get('ptero');
  const { client } = c.get('db');
  const { tenantId } = input;

  const [tenant] = (await client`SELECT * FROM tenants WHERE id = ${tenantId} LIMIT 1`) as [TenantResourceRow?];
  if (!tenant) return { ok: false, status: 404, error: 'Workspace not found' };

  const pkg = await getTeamPackage(client, cfg, tenantId, tenant.packageId);
  const [agg] = (await client`
    SELECT
      COALESCE(SUM(memoryMb), 0) as memoryMb,
      COALESCE(SUM(diskMb), 0) as diskMb,
      COALESCE(SUM(cpuPercent), 0) as cpuPercent,
      COUNT(*) as serverCount
    FROM servers WHERE tenantId = ${tenantId}
  `) as [UsageRow];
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
  if (
    input.memoryMb > rem.memoryMb ||
    input.diskMb > rem.diskMb ||
    input.cpuPercent > rem.cpuPercent ||
    rem.serverSlots < 1
  ) {
    return { ok: false, status: 400, error: 'Insufficient resources' };
  }

  const loc = cfg.locations?.find((l) => l.slug === input.location || l.id === Number(input.location));
  if (!loc) return { ok: false, status: 400, error: 'Invalid location' };
  if ((await locationRequiresPlus(client, loc.id)) && !(await getTeamPlan(client, tenantId)).plus) {
    return { ok: false, status: 403, error: 'Upgrade this workspace to use this location', code: 'PLUS_REQUIRED' };
  }
  await requireFeature(client, 'serverCreation', String(loc.id));
  if (loc.lockedPackage && loc.lockedPackage !== tenant.packageId) {
    return { ok: false, status: 403, error: 'Location locked to another package' };
  }

  let acct: { pteroUserId: number };
  try {
    acct = await ensureTenantPteroUser(c, tenantId);
  } catch (e) {
    const message = e instanceof Error ? e.message : 'Failed to provision tenant account';
    if (message.includes('Discord account must be linked')) {
      return { ok: false, status: 403, error: message };
    }
    return { ok: false, status: 502, error: 'Failed to provision tenant account' };
  }

  const [egg] = (await client`
    SELECT eggId, dockerImage, startup, environment FROM eggs WHERE eggId = ${input.eggId} LIMIT 1
  `) as [EggRow?];
  if (!egg) return { ok: false, status: 400, error: 'Unknown egg' };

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
    name: input.name,
    user: Number(acct.pteroUserId),
    egg: egg.eggId,
    docker_image: egg.dockerImage,
    startup: egg.startup,
    environment,
    limits: { memory: input.memoryMb, swap: -1, disk: input.diskMb, io: 500, cpu: input.cpuPercent },
    feature_limits: { databases: 0, backups: 6, allocations: 1 },
    deploy: { locations: [Number(loc.id)], dedicated_ip: false, port_range: [] },
  };

  try {
    const created = await ptero.createServer(serverSpec);
    const id = randomUUID();
    try {
      await client`INSERT INTO servers ${client([
        {
          id,
          tenantId,
          pteroServerId: created.id,
          pteroIdentifier: created.identifier,
          name: input.name,
          eggId: egg.eggId,
          dockerImage: egg.dockerImage,
          memoryMb: input.memoryMb,
          diskMb: input.diskMb,
          cpuPercent: input.cpuPercent,
          locationId: Number(loc.id),
        },
      ])}`;
    } catch (insertError) {
      try {
        await ptero.deleteServer(created.id);
      } catch (rollbackError) {
        console.error('[Server Creation Rollback Error]:', rollbackError);
      }
      throw insertError;
    }

    c.get('sseBroadcaster')?.broadcast({
      type: 'server_created',
      tenantId,
      data: { id, pteroServerId: created.id, name: input.name, memoryMb: input.memoryMb, diskMb: input.diskMb, cpuPercent: input.cpuPercent },
      userId: input.actorUserId,
    });
    await recordServerActivity(c, tenantId, id, input.actorUserId, 'server:create');
    return { ok: true, id, pteroServerId: created.id, name: input.name };
  } catch (e) {
    console.error('[Server Creation Error]:', e);
    let errorMessage = 'Unknown error';
    if (e instanceof Error) {
      const match = e.message.match(/Ptero POST \/servers failed: \d+ - (.+)/);
      if (match) {
        try {
          const errorData = JSON.parse(match[1]) as { errors?: Array<{ detail?: string }> };
          errorMessage = errorData.errors?.[0]?.detail ?? e.message;
        } catch {
          errorMessage = e.message;
        }
      } else {
        errorMessage = e.message;
      }
    }
    return { ok: false, status: 502, error: errorMessage };
  }
}
