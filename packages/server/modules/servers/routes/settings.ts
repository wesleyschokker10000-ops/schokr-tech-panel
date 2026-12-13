import { getTeamPlan, locationRequiresPlus } from '../../../lib/plus';
/**
 * Server settings routes
 */
import { HTTPException } from 'hono/http-exception';
import { requireFeature } from '../../../lib/features';
import { Hono } from 'hono';
import type { AppEnv } from '../../../lib/hono-env';
import { requireMember } from '../../../lib/servers/auth';
import { ensureTenantPteroUser } from '../../../lib/tenants/pterodactyl';
import { updateServerSettingsSchema } from '../../../lib/servers/schemas';
import { getTenantServer } from '../../../lib/servers/queries';

const router = new Hono<AppEnv>();

router.get('/:tenantId/servers/:id/settings', async (c) => {
  const { client } = c.get('db');
  const ptero = c.get('ptero');
  const tenantId = c.req.param('tenantId');
  const r = await requireMember(c, tenantId);
  if (!r) return c.json({ error: 'Forbidden' }, 403);

  const id = c.req.param('id');
  const srv = await getTenantServer(client, tenantId, id);
  if (!srv) return c.json({ error: 'Server not found' }, 404);

  try {
    const details = await ptero.getServerDetails(srv.pteroServerId);
    return c.json({
      id: srv.id,
      name: details.name || srv.name,
      description: details.description ?? '',
      sftp: { ...details.sftp, username: `tenant_${tenantId.slice(0, 8)}.${srv.pteroIdentifier}` },
      node: details.node,
      pteroServerId: srv.pteroServerId,
      identifier: srv.pteroIdentifier,
      createdAt: srv.createdAt,
    });
  } catch (e) {
    console.error('[Server Settings Load Error]:', e);
    return c.json({ error: 'Failed to load server settings' }, 502);
  }
});

router.patch('/:tenantId/servers/:id/settings', async (c) => {
  const { client } = c.get('db');
  const ptero = c.get('ptero');
  const tenantId = c.req.param('tenantId');
  const r = await requireMember(c, tenantId);
  if (!r) return c.json({ error: 'Forbidden' }, 403);

  const id = c.req.param('id');
  const srv = await getTenantServer(client, tenantId, id);
  if (!srv) return c.json({ error: 'Server not found' }, 404);

  const parsed = updateServerSettingsSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? 'No changes provided' }, 400);
  const { name: providedName, description: providedDescription } = parsed.data;

  let account: { pteroUserId: number };
  try {
    account = await ensureTenantPteroUser(c, tenantId);
  } catch (e) {
    console.error('[Tenant Provisioning Error]:', e);
    const message = e instanceof Error ? e.message : 'Failed to provision tenant account';
    if (message.includes('Discord account must be linked')) {
      return c.json({ error: message }, 403);
    }
    return c.json({ error: 'Failed to provision tenant account' }, 502);
  }

  try {
    const existingDetails = await ptero.getServerDetails(srv.pteroServerId);
    const finalName = providedName !== undefined ? providedName : existingDetails.name || srv.name;
    const finalDescription =
      providedDescription !== undefined ? providedDescription : (existingDetails.description ?? '');

    await ptero.updateServerDetails(srv.pteroServerId, {
      name: finalName,
      description: finalDescription,
      userId: Number(account.pteroUserId),
    });
    if (providedName !== undefined && providedName !== srv.name) {
      await client`UPDATE servers SET name = ${finalName} WHERE id = ${srv.id}`;
    }
    const updated = await ptero.getServerDetails(srv.pteroServerId);
    return c.json({
      id: srv.id,
      name: updated.name || finalName,
      description: updated.description ?? finalDescription,
      sftp: updated.sftp,
      node: updated.node,
      pteroServerId: srv.pteroServerId,
      identifier: srv.pteroIdentifier,
    });
  } catch (e) {
    console.error('[Server Settings Update Error]:', e);
    return c.json({ error: 'Failed to update server settings' }, 502);
  }
});

router.get('/:tenantId/servers/:id/settings/transfer-targets', async (c) => {
  const { client } = c.get('db');
  const ptero = c.get('ptero');
  const tenantId = c.req.param('tenantId');
  if (!(await requireMember(c, tenantId))) return c.json({ error: 'Forbidden' }, 403);
  const srv = await getTenantServer(client, tenantId, c.req.param('id'));
  if (!srv) return c.json({ error: 'Server not found' }, 404);
  try {
    const [details, nodes, currentAllocations] = await Promise.all([
      ptero.getServerDetails(srv.pteroServerId),
      ptero.listNodes(),
      ptero.listServerAllocations(srv.pteroIdentifier),
    ]);
    const plus = (await getTeamPlan(client, tenantId)).plus;
    const locked = await client`SELECT locationId FROM location_access WHERE plusOnly = TRUE`;
    const lockedIds = new Set(locked.map((row: { locationId: number }) => Number(row.locationId)));
    const currentNodeId = Number(details.node?.id);
    const candidates = nodes.filter(
      (node) =>
        node.id !== currentNodeId &&
        (plus || !lockedIds.has(node.locationId)) &&
        !node.maintenanceMode &&
        node.memory >= srv.memoryMb &&
        node.disk >= srv.diskMb,
    );
    const targets = await Promise.all(
      candidates.map(async (node) => {
        const allocations = await ptero.listNodeAllocations(node.id);
        return {
          id: node.id,
          name: node.name,
          fqdn: node.fqdn,
          locationId: node.locationId,
          freeAllocations: allocations.filter((a) => !a.assigned).length,
        };
      }),
    );
    return c.json({
      currentNodeId,
      targets: targets.filter((node) => node.freeAllocations >= Math.max(1, currentAllocations.length)),
    });
  } catch (error) {
    console.error('[Transfer Targets Error]:', error);
    return c.json({ error: 'Could not load transfer targets' }, 502);
  }
});

router.post('/:tenantId/servers/:id/settings/transfer/cancel', async (c) => {
  const tenantId = c.req.param('tenantId');
  const member = await requireMember(c, tenantId);
  if (!member || member.access.role !== 'owner')
    return c.json({ error: 'Only the team owner can cancel transfers' }, 403);
  const srv = await getTenantServer(c.get('db').client, tenantId, c.req.param('id'));
  if (!srv) return c.json({ error: 'Server not found' }, 404);
  try {
    await c.get('ptero').cancelServerTransfer(srv.pteroServerId);
    return c.json({ status: 'cancelling' }, 202);
  } catch (error) {
    console.error('[Cancel Transfer Error]:', error);
    return c.json({ error: 'The node could not cancel this transfer. Please try again or contact support.' }, 502);
  }
});

router.post('/:tenantId/servers/:id/settings/transfer', async (c) => {
  const { client } = c.get('db');
  const ptero = c.get('ptero');
  const tenantId = c.req.param('tenantId');
  const member = await requireMember(c, tenantId);
  if (!member) return c.json({ error: 'Forbidden' }, 403);
  const [owner] =
    await client`SELECT 1 FROM tenants WHERE id = ${tenantId} AND ownerUserId = ${member.sess.userId} LIMIT 1`;
  if (!owner) return c.json({ error: 'Only the team owner can transfer servers' }, 403);
  const srv = await getTenantServer(client, tenantId, c.req.param('id'));
  if (!srv) return c.json({ error: 'Server not found' }, 404);
  const body = await c.req.json().catch(() => ({}));
  await requireFeature(client, 'serverTransfers');
  const nodeId = Number(body?.nodeId);
  if (!Number.isInteger(nodeId) || nodeId <= 0) return c.json({ error: 'Invalid target node' }, 400);
  try {
    const [details, nodes, currentAllocations] = await Promise.all([
      ptero.getServerDetails(srv.pteroServerId),
      ptero.listNodes(),
      ptero.listServerAllocations(srv.pteroIdentifier),
    ]);
    if (Number(details.node?.id) === nodeId) return c.json({ error: 'Choose another node' }, 400);
    const node = nodes.find((item) => item.id === nodeId);
    if (node && (await locationRequiresPlus(client, node.locationId)) && !(await getTeamPlan(client, tenantId)).plus)
      return c.json({ error: 'Upgrade this team to Plus to transfer to this location' }, 403);
    if (node) await requireFeature(client, 'serverTransfers', String(node.locationId));
    const source = nodes.find((item) => item.id === Number(details.node?.id));
    if (source) await requireFeature(client, 'serverTransfers', String(source.locationId));
    if (!node || node.maintenanceMode || node.memory < srv.memoryMb || node.disk < srv.diskMb)
      return c.json({ error: 'Target node is unavailable' }, 409);
    const free = (await ptero.listNodeAllocations(nodeId)).filter((item) => !item.assigned);
    const needed = Math.max(1, currentAllocations.length);
    if (free.length < needed) return c.json({ error: `Target node needs ${needed} free allocations` }, 409);
    await ptero.transferServer(
      srv.pteroServerId,
      nodeId,
      free[0].id,
      free.slice(1, needed).map((item) => item.id),
    );
    await client`UPDATE servers SET locationId = ${node.locationId} WHERE id = ${srv.id}`;
    return c.json({ status: 'started', targetNodeId: nodeId }, 202);
  } catch (error) {
    if (error instanceof HTTPException) throw error;
    console.error('[Server Transfer Error]:', error);
    return c.json({ error: 'Could not start server transfer' }, 502);
  }
});

export default router;
