import { getTeamPackage } from '../../../lib/plus';
/**
 * Resource usage and management routes
 */
import { Hono } from 'hono';
import type { AppEnv } from '../../../lib/hono-env';
import { requireMember } from '../../../lib/servers/auth';
import { remainingResources, sumUsedResources } from '../../../lib/resources';
import { getTenantServer, resolveAllocationAndLimits } from '../../../lib/servers/queries';
import type { TenantResourceRow } from '../../../lib/servers/queries';

const router = new Hono<AppEnv>();

router.patch('/:tenantId/servers/:id/resources', async (c) => {
  const { client } = c.get('db');
  const ptero = c.get('ptero');
  const cfg = c.get('config');
  const tenantId = c.req.param('tenantId');
  const r = await requireMember(c, tenantId);
  if (!r) return c.json({ error: 'Forbidden' }, 403);

  const id = c.req.param('id');
  const srv = await getTenantServer(client, tenantId, id);
  if (!srv) return c.json({ error: 'Server not found' }, 404);

  const body: Record<string, unknown> = await c.req.json().catch(() => ({}));
  const memoryMb = Number(body['memoryMb']);
  const diskMb = Number(body['diskMb']);
  const cpuPercent = Number(body['cpuPercent']);
  if (
    !Number.isFinite(memoryMb) ||
    !Number.isFinite(diskMb) ||
    !Number.isFinite(cpuPercent) ||
    memoryMb <= 0 ||
    diskMb <= 0 ||
    cpuPercent <= 0
  ) {
    return c.json({ error: 'Invalid payload' }, 400);
  }

  try {
    const [tenant] = (await client`SELECT * FROM tenants WHERE id = ${tenantId} LIMIT 1`) as [TenantResourceRow];
    const pkg = await getTeamPackage(client, cfg, tenantId, tenant.packageId);
    const other =
      (await client`SELECT memoryMb, diskMb, cpuPercent FROM servers WHERE tenantId = ${tenantId} AND id <> ${id}`) as Array<{
        memoryMb: number;
        diskMb: number;
        cpuPercent: number;
      }>;
    const used = sumUsedResources(other);
    const rem = remainingResources(
      pkg,
      {
        memoryMb: tenant.extraMemoryMb,
        diskMb: tenant.extraDiskMb,
        cpuPercent: tenant.extraCpuPercent,
        serverSlots: tenant.extraServerSlots,
      },
      { memoryMb: used.memoryMb, diskMb: used.diskMb, cpuPercent: used.cpuPercent, servers: other.length + 1 },
    );

    if (memoryMb > rem.memoryMb || diskMb > rem.diskMb || cpuPercent > rem.cpuPercent) {
      return c.json({ error: 'Insufficient resources' }, 400);
    }

    const { allocationId, featureLimits } = await resolveAllocationAndLimits(ptero, srv);
    if (!allocationId) {
      return c.json({ error: 'Failed to resolve server allocation' }, 502);
    }

    await ptero.updateServerBuild(srv.pteroServerId, {
      allocation: allocationId,
      memory: memoryMb,
      disk: diskMb,
      cpu: cpuPercent,
      feature_limits: featureLimits,
    });
    await client`UPDATE servers SET memoryMb = ${memoryMb}, diskMb = ${diskMb}, cpuPercent = ${cpuPercent} WHERE id = ${id}`;

    return c.json({ memoryMb, diskMb, cpuPercent });
  } catch (e) {
    console.error('[Server Resources Update Error]:', e);
    return c.json({ error: 'Failed to update server resources' }, 502);
  }
});

export default router;
