import { withSnapshotLock } from '../../../lib/team-snapshots';
import { getTeamPlan } from '../../../lib/plus';
/**
 * Network allocation management routes
 */
import { requireFeature } from '../../../lib/features';
import { Hono } from 'hono';
import type { AppEnv } from '../../../lib/hono-env';
import { requireMember } from '../../../lib/servers/auth';
import { mapNetworkAllocation } from '../../../lib/servers/mappers';
import { getTenantServer, resolveAllocationAndLimits } from '../../../lib/servers/queries';
import { ALLOCATION_SLOT_PRICE_CENTS } from '../../../lib/servers/constants';

const router = new Hono<AppEnv>();
router.use('/:tenantId/servers/:id/network/*', async (c, next) => {
  if (c.req.method === 'GET') return next();
  return withSnapshotLock(`network:${c.req.param('tenantId')}:${c.req.param('id')}`, () => next());
});

router.get('/:tenantId/servers/:id/network/allocations', async (c) => {
  const { client } = c.get('db');
  const ptero = c.get('ptero');
  const tenantId = c.req.param('tenantId');
  const r = await requireMember(c, tenantId);
  if (!r) return c.json({ error: 'Forbidden' }, 403);

  const id = c.req.param('id');
  const srv = await getTenantServer(client, tenantId, id);
  if (!srv) return c.json({ error: 'Server not found' }, 404);

  try {
    const allocations = await ptero.listServerAllocations(srv.pteroIdentifier);
    const [pool] =
      await client`SELECT extraAllocationSlots, availableAllocationSlots FROM tenants WHERE id = ${tenantId} LIMIT 1`;
    return c.json({
      items: allocations.map(mapNetworkAllocation),
      slots: {
        included: (await getTeamPlan(client, tenantId)).plus ? 10 : 0,
        purchased: Number(pool?.extraAllocationSlots) || 0,
        available: Number(pool?.availableAllocationSlots) || 0,
        assigned: Number(srv.extraAllocationSlots) || 0,
        limit: 1 + Math.max(Number(srv.extraAllocationSlots) || 0, (await getTeamPlan(client, tenantId)).plus ? 10 : 0),
        priceCents: ALLOCATION_SLOT_PRICE_CENTS,
      },
    });
  } catch (error) {
    console.error('[Server Network Allocations Load Error]:', error);
    return c.json({ error: 'Failed to load network allocations' }, 502);
  }
});

router.post('/:tenantId/servers/:id/network/allocations', async (c) => {
  const { client } = c.get('db');
  const ptero = c.get('ptero');
  const tenantId = c.req.param('tenantId');
  const r = await requireMember(c, tenantId);
  if (!r) return c.json({ error: 'Forbidden' }, 403);

  const id = c.req.param('id');
  const srv = await getTenantServer(client, tenantId, id);
  if (!srv) return c.json({ error: 'Server not found' }, 404);

  try {
    const allocationsBefore = await ptero.listServerAllocations(srv.pteroIdentifier);
    const plus = (await getTeamPlan(client, tenantId)).plus;
    const limit = 1 + Math.max(Number(srv.extraAllocationSlots) || 0, plus ? 10 : 0);
    if (allocationsBefore.length >= limit) {
      return c.json({ error: 'Allocation limit reached. Buy and assign another slot first.' }, 409);
    }
    if (plus) {
      const { allocationId, featureLimits } = await resolveAllocationAndLimits(ptero, srv);
      if (!allocationId) return c.json({ error: 'Primary allocation not found' }, 502);
      await ptero.updateServerBuild(srv.pteroServerId, {
        allocation: allocationId,
        memory: srv.memoryMb,
        disk: srv.diskMb,
        cpu: srv.cpuPercent,
        feature_limits: {
          databases: featureLimits?.databases ?? 0,
          backups: featureLimits?.backups ?? 6,
          allocations: Math.max(limit, allocationsBefore.length),
        },
      });
    }
    await ptero.createServerAllocation(srv.pteroIdentifier);
    const allocations = await ptero.listServerAllocations(srv.pteroIdentifier);
    return c.json({ items: allocations.map(mapNetworkAllocation) }, 201);
  } catch (error) {
    console.error('[Server Network Allocation Create Error]:', error);
    return c.json({ error: 'Failed to create allocation' }, 502);
  }
});

router.patch('/:tenantId/servers/:id/network/slots', async (c) => {
  await requireFeature(c.get('db').client, 'storePurchases');
  const { client } = c.get('db');
  const ptero = c.get('ptero');
  const tenantId = c.req.param('tenantId');
  const member = await requireMember(c, tenantId);
  if (!member) return c.json({ error: 'Forbidden' }, 403);
  const [owner] =
    await client`SELECT 1 FROM tenants WHERE id = ${tenantId} AND ownerUserId = ${member.sess.userId} LIMIT 1`;
  if (!owner) return c.json({ error: 'Only the team owner can assign allocation slots' }, 403);
  const srv = await getTenantServer(client, tenantId, c.req.param('id'));
  if (!srv) return c.json({ error: 'Server not found' }, 404);
  const body = await c.req.json().catch(() => ({}));
  const assigned = Number(body?.assigned);
  if (!Number.isInteger(assigned) || assigned < 0 || assigned > 30) {
    return c.json({ error: 'Assigned slots must be between 0 and 30' }, 400);
  }
  const included = (await getTeamPlan(client, tenantId)).plus ? 10 : 0;
  const previous = Number(srv.extraAllocationSlots) || 0;
  const delta = assigned - previous;
  if (delta === 0) return c.json({ assigned, limit: 1 + assigned });

  const allocations = await ptero.listServerAllocations(srv.pteroIdentifier);
  if (allocations.length > 1 + Math.max(assigned, included)) {
    return c.json({ error: 'Remove unused allocations before unassigning slots' }, 409);
  }
  if (delta > 0) {
    const reserved =
      await client`UPDATE tenants SET availableAllocationSlots = availableAllocationSlots - ${delta} WHERE id = ${tenantId} AND availableAllocationSlots >= ${delta}`;
    if (Number(reserved?.count || 0) === 0) return c.json({ error: 'Not enough unassigned slots' }, 409);
  }

  const { allocationId, featureLimits } = await resolveAllocationAndLimits(ptero, srv);
  if (!allocationId) {
    if (delta > 0)
      await client`UPDATE tenants SET availableAllocationSlots = availableAllocationSlots + ${delta} WHERE id = ${tenantId}`;
    return c.json({ error: 'Could not resolve primary allocation' }, 502);
  }
  try {
    await ptero.updateServerBuild(srv.pteroServerId, {
      allocation: allocationId,
      memory: srv.memoryMb,
      disk: srv.diskMb,
      cpu: srv.cpuPercent,
      feature_limits: {
        databases: featureLimits?.databases ?? 0,
        backups: featureLimits?.backups ?? 6,
        allocations: Math.max(1 + assigned, 1 + included, allocations.length),
      },
    });
    await client`UPDATE servers SET extraAllocationSlots = ${assigned} WHERE id = ${srv.id} AND tenantId = ${tenantId}`;
    if (delta < 0) {
      await client`UPDATE tenants SET availableAllocationSlots = availableAllocationSlots + ${-delta} WHERE id = ${tenantId}`;
    }
    return c.json({ assigned, limit: 1 + assigned });
  } catch (error) {
    if (delta > 0)
      await client`UPDATE tenants SET availableAllocationSlots = availableAllocationSlots + ${delta} WHERE id = ${tenantId}`;
    console.error('[Allocation Slot Assignment Error]:', error);
    return c.json({ error: 'Failed to update allocation limit' }, 502);
  }
});

router.post('/:tenantId/servers/:id/network/allocations/:allocationId/primary', async (c) => {
  const { client } = c.get('db');
  const ptero = c.get('ptero');
  const tenantId = c.req.param('tenantId');
  const r = await requireMember(c, tenantId);
  if (!r) return c.json({ error: 'Forbidden' }, 403);

  const id = c.req.param('id');
  const allocationId = Number(c.req.param('allocationId'));
  if (!Number.isFinite(allocationId) || allocationId <= 0) {
    return c.json({ error: 'Invalid allocation id' }, 400);
  }

  const srv = await getTenantServer(client, tenantId, id);
  if (!srv) return c.json({ error: 'Server not found' }, 404);

  try {
    await ptero.setPrimaryServerAllocation(srv.pteroIdentifier, allocationId);
    const allocations = await ptero.listServerAllocations(srv.pteroIdentifier);
    return c.json({ items: allocations.map(mapNetworkAllocation) });
  } catch (error) {
    console.error('[Server Network Allocation Primary Error]:', error);
    return c.json({ error: 'Failed to set primary allocation' }, 502);
  }
});

router.delete('/:tenantId/servers/:id/network/allocations/:allocationId', async (c) => {
  const { client } = c.get('db');
  const ptero = c.get('ptero');
  const tenantId = c.req.param('tenantId');
  const r = await requireMember(c, tenantId);
  if (!r) return c.json({ error: 'Forbidden' }, 403);

  const id = c.req.param('id');
  const allocationId = Number(c.req.param('allocationId'));
  if (!Number.isFinite(allocationId) || allocationId <= 0) {
    return c.json({ error: 'Invalid allocation id' }, 400);
  }

  const srv = await getTenantServer(client, tenantId, id);
  if (!srv) return c.json({ error: 'Server not found' }, 404);

  try {
    await ptero.deleteServerAllocation(srv.pteroIdentifier, allocationId);
    const allocations = await ptero.listServerAllocations(srv.pteroIdentifier);
    return c.json({ items: allocations.map(mapNetworkAllocation) });
  } catch (error) {
    console.error('[Server Network Allocation Delete Error]:', error);
    return c.json({ error: 'Failed to delete allocation' }, 502);
  }
});

export default router;
