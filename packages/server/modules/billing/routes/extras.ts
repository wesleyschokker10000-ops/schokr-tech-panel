import { Hono } from 'hono';
import type { AppEnv } from '../../../lib/hono-env';
import { requireTenantPermission } from '../../../lib/tenants/auth';
import { snapshotPool, getTeamPlan } from '../../../lib/plus';
import { deleteTeamSnapshot, snapshotDownload, type TeamSnapshot } from '../../../lib/team-snapshots';
import { SNAPSHOT_SLOT_PRICE_CENTS } from '../../../lib/servers/constants';
import { checkEconomyEligibility } from '../../../lib/economy';
import { requireFeature } from '../../../lib/features';
import { changeWalletBalance, operationId, runEconomyOperation, WalletError } from '../../../lib/wallet/service';
import { broadcastCreditsUpdated } from '../../../lib/tenants/sse';

const router = new Hono<AppEnv>();
router.get('/:tenantId/extra-resources', async (c) => {
  const tenantId = c.req.param('tenantId');
  const access = await requireTenantPermission(c, tenantId, 'servers:view');
  if (!access || access.access.serverIds !== '*')
    return c.json({ error: 'Team-wide resource access is required' }, 403);
  const { client } = c.get('db');
  const [pool] =
    await client`SELECT extraAllocationSlots, availableAllocationSlots FROM tenants WHERE id = ${tenantId}`;
  const plan = await getTeamPlan(client, tenantId);
  return c.json({
    snapshots: { ...(await snapshotPool(client, tenantId)), priceCents: SNAPSHOT_SLOT_PRICE_CENTS },
    allocations: {
      purchased: Number(pool?.extraAllocationSlots || 0),
      available: Number(pool?.availableAllocationSlots || 0),
      includedPerServer: plan.plus ? 10 : 0,
    },
    servers:
      await client`SELECT id, name, extraAllocationSlots, (SELECT COUNT(*) FROM team_snapshots ts WHERE ts.serverId = servers.id AND ts.status != 'failed') AS snapshots FROM servers WHERE tenantId = ${tenantId} ORDER BY name`,
  });
});
router.get('/:tenantId/snapshots', async (c) => {
  const tenantId = c.req.param('tenantId');
  const access = await requireTenantPermission(c, tenantId, 'servers:snapshots');
  if (!access || access.access.serverIds !== '*')
    return c.json({ error: 'Team-wide snapshot access is required' }, 403);
  const { client } = c.get('db');
  return c.json({
    ...(await snapshotPool(client, tenantId)),
    items:
      await client`SELECT id, serverId, serverName, name, status, sizeBytes, createdAt, completedAt FROM team_snapshots WHERE tenantId = ${tenantId} ORDER BY createdAt DESC`,
  });
});
router.post('/:tenantId/snapshot-slots', async (c) => {
  const tenantId = c.req.param('tenantId');
  const member = await requireTenantPermission(c, tenantId, 'store:purchase');
  if (!member || member.access.role !== 'owner')
    return c.json({ error: 'Only the team owner can buy snapshot slots' }, 403);
  const { client } = c.get('db');
  await requireFeature(client, 'storePurchases');
  const eligibility = await checkEconomyEligibility(c, member.sess.userId);
  if (!eligibility.allowed) return c.json({ error: eligibility.error }, 403);
  const pool = await snapshotPool(client, tenantId);
  if (pool.plus) return c.json({ error: '20 snapshots are already included with Plus' }, 409);
  const id = operationId(`team-snapshot-slot:${tenantId}`, c.req.header('idempotency-key'));
  const result = await runEconomyOperation(client, id, {}, async (tx) => {
    const grant =
      await tx`UPDATE team_snapshot_pools SET slots = slots + 1 WHERE tenantId = ${tenantId} AND slots < 100`;
    if (!Number(grant.count)) throw new WalletError('Maximum 100 snapshot slots', 409);
    const charge = await changeWalletBalance(tx, {
      tenantId,
      amountCents: -SNAPSHOT_SLOT_PRICE_CENTS,
      source: 'snapshot_purchase',
      description: 'Team snapshot slot',
      operationId: id,
    });
    return { ok: true, balanceCents: charge.balanceCents };
  });
  broadcastCreditsUpdated(c, tenantId, result.balanceCents);
  return c.json(result);
});
router.post('/:tenantId/snapshots/:snapshotId/download', async (c) => {
  const tenantId = c.req.param('tenantId');
  const access = await requireTenantPermission(c, tenantId, 'servers:snapshots');
  if (!access || access.access.serverIds !== '*')
    return c.json({ error: 'Team-wide snapshot access is required' }, 403);
  const [snapshot] = await c.get('db').client<
    TeamSnapshot[]
  >`SELECT * FROM team_snapshots WHERE tenantId = ${tenantId} AND id = ${c.req.param('snapshotId')}`;
  if (!snapshot) return c.json({ error: 'Snapshot not found' }, 404);
  return c.json({ url: await snapshotDownload(snapshot) });
});
router.delete('/:tenantId/snapshots/:snapshotId', async (c) => {
  const tenantId = c.req.param('tenantId');
  const member = await requireTenantPermission(c, tenantId, 'servers:snapshots');
  if (!member || member.access.role !== 'owner')
    return c.json({ error: 'Only the team owner can delete team snapshots' }, 403);
  const [snapshot] = await c.get('db').client<
    TeamSnapshot[]
  >`SELECT * FROM team_snapshots WHERE tenantId = ${tenantId} AND id = ${c.req.param('snapshotId')}`;
  if (!snapshot) return c.json({ error: 'Snapshot not found' }, 404);
  await deleteTeamSnapshot(c.get('db').client, c.get('ptero'), snapshot);
  return c.json({ ok: true });
});
export default router;
