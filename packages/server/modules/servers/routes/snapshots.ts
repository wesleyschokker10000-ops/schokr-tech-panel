import { hasTenantPermission } from '../../../lib/tenants/rbac';
import { requireFeature } from '../../../lib/features';
import { Hono } from 'hono';
import type { AppEnv } from '../../../lib/hono-env';
import {
  createTeamSnapshot,
  syncTeamSnapshots,
  snapshotStorageConfigured,
  snapshotDownload,
  deleteTeamSnapshot,
  type TeamSnapshot,
} from '../../../lib/team-snapshots';
import { snapshotPool } from '../../../lib/plus';
import { requireMember } from '../../../lib/servers/auth';
import { getTenantServer } from '../../../lib/servers/queries';
import { AUTOMATIC_SNAPSHOT_DAILY_CENTS, SNAPSHOT_SLOT_PRICE_CENTS } from '../../../lib/servers/constants';
import { checkEconomyEligibility } from '../../../lib/economy';
import { broadcastCreditsUpdated } from '../../../lib/tenants/sse';
import { changeWalletBalance, operationId, runEconomyOperation, WalletError } from '../../../lib/wallet/service';

const router = new Hono<AppEnv>();
async function context(c: Parameters<typeof requireMember>[0]) {
  const tenantId = c.req.param('tenantId') || '';
  const member = await requireMember(c, tenantId);
  if (!member) return null;
  const { client } = c.get('db');
  const server = await getTenantServer(client, tenantId, c.req.param('id') || '');
  if (!server) return null;
  const [owner] =
    await client`SELECT 1 FROM tenants WHERE id = ${tenantId} AND ownerUserId = ${member.sess.userId} LIMIT 1`;
  return {
    tenantId,
    member,
    server,
    owner: !!owner,
    client,
    ptero: c.get('ptero'),
    configured: !!c.get('config').cloudSnapshots?.enabled && snapshotStorageConfigured(),
  };
}

router.get('/:tenantId/servers/:id/snapshots', async (c) => {
  const x = await context(c);
  if (!x) return c.json({ error: 'Forbidden or server not found' }, 403);
  const [settings] =
    await x.client`SELECT enabled, hourUtc, lastRunAt, pausedReason FROM server_snapshot_settings WHERE serverId = ${x.server.id} LIMIT 1`;
  try {
    await syncTeamSnapshots(x.client, x.ptero, x.server, false);
    const pool = await snapshotPool(x.client, x.tenantId);
    return c.json({
      configured: x.configured,
      enabled: !!settings?.enabled,
      hourUtc: Number(settings?.hourUtc ?? 3),
      lastRunAt: settings?.lastRunAt ?? null,
      pausedReason: settings?.pausedReason ?? null,
      limit: pool.limit,
      used: pool.used,
      slotPriceCents: SNAPSHOT_SLOT_PRICE_CENTS,
      dailyPriceCents: pool.plus ? 0 : AUTOMATIC_SNAPSHOT_DAILY_CENTS,
      items:
        await x.client`SELECT id, name, status, sizeBytes, createdAt, completedAt FROM team_snapshots WHERE tenantId = ${x.tenantId} AND serverId = ${x.server.id} ORDER BY createdAt DESC`,
    });
  } catch (error) {
    console.error('[Snapshots List Error]:', error);
    return c.json({ error: 'Failed to list snapshots' }, 502);
  }
});

router.post('/:tenantId/servers/:id/snapshots', async (c) => {
  const x = await context(c);
  if (!x) return c.json({ error: 'Forbidden or server not found' }, 403);
  if (!x.configured) return c.json({ error: 'Snapshots are currently unavailable' }, 503);
  try {
    return c.json(await createTeamSnapshot(x.client, x.ptero, x.server), 202);
  } catch (error) {
    if (error instanceof WalletError) return c.json({ error: error.message }, error.status);
    console.error('[Snapshot Create Error]:', error);
    return c.json({ error: 'Failed to create snapshot' }, 502);
  }
});

router.post('/:tenantId/servers/:id/snapshots/enable', async (c) => {
  const x = await context(c);
  if (!x) return c.json({ error: 'Forbidden or server not found' }, 403);
  if (!x.owner) return c.json({ error: 'Only the team owner can enable automatic snapshots' }, 403);
  if (!x.configured) return c.json({ error: 'Snapshots are currently unavailable' }, 503);
  const body = await c.req.json().catch(() => ({}));
  const hour = body.hourUtc === undefined ? 3 : Number(body.hourUtc);
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) return c.json({ error: 'hourUtc must be 0–23' }, 400);
  const now = new Date().toISOString();
  await x.client`INSERT INTO server_snapshot_settings ${x.client([{ serverId: x.server.id, tenantId: x.tenantId, enabled: 1, hourUtc: hour, createdAt: now, updatedAt: now }])} ON CONFLICT(serverId) DO UPDATE SET enabled = 1, hourUtc = ${hour}, pausedReason = NULL, updatedAt = ${now}`;
  return c.json({ enabled: true, hourUtc: hour });
});

router.post('/:tenantId/servers/:id/snapshots/disable', async (c) => {
  const x = await context(c);
  if (!x) return c.json({ error: 'Forbidden or server not found' }, 403);
  if (!x.owner) return c.json({ error: 'Only the team owner can disable automatic snapshots' }, 403);
  await x.client`UPDATE server_snapshot_settings SET enabled = 0, updatedAt = ${new Date().toISOString()} WHERE serverId = ${x.server.id}`;
  return c.json({ enabled: false });
});

// Legacy slot purchase URL now adds to the team's shared pool.
router.post('/:tenantId/servers/:id/snapshots/slots', async (c) => {
  await requireFeature(c.get('db').client, 'storePurchases');
  const x = await context(c);
  if (!x || !x.owner) return c.json({ error: 'Forbidden' }, 403);
  const eligibility = await checkEconomyEligibility(c, x.member.sess.userId);
  if (!eligibility.allowed) return c.json({ error: eligibility.error }, 403);
  const pool = await snapshotPool(x.client, x.tenantId);
  if (pool.plus) return c.json({ error: 'Your team already includes 20 snapshots with Plus' }, 409);
  const id = operationId(`snapshot-slot:${x.member.sess.userId}:${x.tenantId}`, c.req.header('idempotency-key'));
  const result = await runEconomyOperation(x.client, id, {}, async (tx) => {
    const grant =
      await tx`UPDATE team_snapshot_pools SET slots = slots + 1 WHERE tenantId = ${x.tenantId} AND slots < 100`;
    if (!Number(grant.count)) throw new WalletError('Maximum 100 purchased snapshot slots', 409);
    const { balanceCents } = await changeWalletBalance(tx, {
      tenantId: x.tenantId,
      amountCents: -SNAPSHOT_SLOT_PRICE_CENTS,
      source: 'snapshot_purchase',
      description: 'Team snapshot slot',
      operationId: id,
    });
    return { limit: pool.limit + 1, balanceCents };
  });
  broadcastCreditsUpdated(c, x.tenantId, result.balanceCents);
  return c.json({ limit: result.limit });
});

router.post('/:tenantId/servers/:id/snapshots/:snapshotId/download', async (c) => {
  const x = await context(c);
  if (!x) return c.json({ error: 'Forbidden' }, 403);
  const [snapshot] = await x.client<
    TeamSnapshot[]
  >`SELECT * FROM team_snapshots WHERE id = ${c.req.param('snapshotId')} AND tenantId = ${x.tenantId}`;
  if (
    !snapshot ||
    (snapshot.serverId &&
      !hasTenantPermission(x.member.access, 'servers:snapshots', { serverId: snapshot.serverId })) ||
    (!snapshot.serverId && x.member.access.serverIds !== '*')
  )
    return c.json({ error: 'Snapshot not found' }, 404);
  return c.json({ url: await snapshotDownload(snapshot) });
});
router.post('/:tenantId/servers/:id/snapshots/:snapshotId/restore', async (c) => {
  const x = await context(c);
  if (!x) return c.json({ error: 'Forbidden' }, 403);
  const [snapshot] = await x.client<
    TeamSnapshot[]
  >`SELECT * FROM team_snapshots WHERE id = ${c.req.param('snapshotId')} AND tenantId = ${x.tenantId}`;
  if (
    !snapshot ||
    (snapshot.serverId &&
      !hasTenantPermission(x.member.access, 'servers:snapshots', { serverId: snapshot.serverId })) ||
    (!snapshot.serverId && x.member.access.serverIds !== '*')
  )
    return c.json({ error: 'Snapshot not found' }, 404);
  const url = await snapshotDownload(snapshot);
  const details = await x.ptero.getServerDetails(x.server.pteroServerId);
  const raw = details.raw as {
    attributes?: { uuid?: string; node?: number; status?: string | null };
    data?: { attributes?: { uuid?: string; node?: number; status?: string | null } };
  };
  const attrs = raw.attributes || raw.data?.attributes;
  if (!attrs?.uuid || !attrs.node) throw new Error('Could not resolve server node');
  if (attrs.status)
    return c.json({ error: 'Wait for the server’s current operation to finish before restoring.' }, 409);
  const connection = await x.ptero.getNodeConnection(attrs.node);
  const endpoint = `${connection.baseUrl}/api/servers/${attrs.uuid}`;
  const headers = { Authorization: `Bearer ${connection.token}`, 'Content-Type': 'application/json' };
  const current = await fetch(endpoint, { headers, signal: AbortSignal.timeout(10000) });
  if (!current.ok) return c.json({ error: 'Could not check server state' }, 502);
  const state = (await current.json()) as {
    state?: string;
    is_suspended?: boolean;
    is_installing?: boolean;
    is_transferring?: boolean;
    is_restoring?: boolean;
  };
  if (
    state.state !== 'offline' ||
    state.is_suspended ||
    state.is_installing ||
    state.is_transferring ||
    state.is_restoring
  )
    return c.json(
      { error: 'Stop the server and wait for current operations to finish before restoring a snapshot.' },
      409,
    );
  const restored = await fetch(`${endpoint}/backup/${snapshot.id}/restore`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ adapter: 's3', truncate_directory: true, download_url: url }),
    signal: AbortSignal.timeout(30000),
  });
  if (!restored.ok) return c.json({ error: 'The node could not start the snapshot restore' }, 502);
  return c.json({ ok: true }, 202);
});
router.delete('/:tenantId/servers/:id/snapshots/:snapshotId', async (c) => {
  const x = await context(c);
  if (!x) return c.json({ error: 'Forbidden' }, 403);
  const [snapshot] = await x.client<
    TeamSnapshot[]
  >`SELECT * FROM team_snapshots WHERE id = ${c.req.param('snapshotId')} AND tenantId = ${x.tenantId} AND serverId = ${x.server.id}`;
  if (
    !snapshot ||
    (snapshot.serverId &&
      !hasTenantPermission(x.member.access, 'servers:snapshots', { serverId: snapshot.serverId })) ||
    (!snapshot.serverId && x.member.access.serverIds !== '*')
  )
    return c.json({ error: 'Snapshot not found' }, 404);
  await deleteTeamSnapshot(x.client, x.ptero, snapshot);
  return c.json({ ok: true });
});
export default router;
