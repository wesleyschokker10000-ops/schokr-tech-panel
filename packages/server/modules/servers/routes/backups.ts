/**
 * Backup management routes
 */
import { Hono } from 'hono';
import type { AppEnv } from '../../../lib/hono-env';
import { requireMember } from '../../../lib/servers/auth';
import { CLOUD_SNAPSHOT_PREFIX } from '../../../lib/servers/constants';
import { getTenantServer } from '../../../lib/servers/queries';

const router = new Hono<AppEnv>();

router.get('/:tenantId/servers/:id/backups', async (c) => {
  const { client } = c.get('db');
  const ptero = c.get('ptero');
  const tenantId = c.req.param('tenantId');
  const r = await requireMember(c, tenantId);
  if (!r) return c.json({ error: 'Forbidden' }, 403);

  const id = c.req.param('id');
  const srv = await getTenantServer(client, tenantId, id);
  if (!srv) return c.json({ error: 'Server not found' }, 404);

  try {
    const list = await ptero.listServerBackups(srv.pteroIdentifier);
    const items = list
      .filter((b) => !String(b.name || '').startsWith(CLOUD_SNAPSHOT_PREFIX))
      .map((b) => ({
        id: b.uuid,
        name: b.name,
        status: b.completedAt ? 'completed' : 'processing',
        sizeBytes: b.bytes ?? null,
        checksumSha256: b.sha256Hash ?? null,
        createdAt: b.createdAt,
        completedAt: b.completedAt ?? null,
      }));
    return c.json({ items });
  } catch (error) {
    console.error('[Server Backups List Error]:', error);
    return c.json({ error: 'Failed to list backups' }, 502);
  }
});

router.post('/:tenantId/servers/:id/backups', async (c) => {
  const { client } = c.get('db');
  const ptero = c.get('ptero');
  const tenantId = c.req.param('tenantId');
  const r = await requireMember(c, tenantId);
  if (!r) return c.json({ error: 'Forbidden' }, 403);

  const id = c.req.param('id');
  const srv = await getTenantServer(client, tenantId, id);
  if (!srv) return c.json({ error: 'Server not found' }, 404);

  try {
    const existing = await ptero.listServerBackups(srv.pteroIdentifier);
    const completedNormals = existing.filter(
      (b) => !!b.completedAt && !String(b.name || '').startsWith(CLOUD_SNAPSHOT_PREFIX),
    ).length;
    if (completedNormals >= 3) {
      return c.json({ error: 'Backup limit reached (3). Delete an existing backup to create a new one.' }, 400);
    }
  } catch (e) {
    console.warn('[Server Backups] Failed to check existing backups, proceeding:', e);
  }

  const body: Record<string, unknown> = await c.req.json().catch(() => ({}));
  const requestedName = typeof body['name'] === 'string' ? body['name'].trim() : '';

  try {
    const created = await ptero.createServerBackup(
      srv.pteroIdentifier,
      requestedName ? { name: requestedName } : undefined,
    );
    const item = {
      id: created.uuid,
      name: created.name,
      status: created.completedAt ? 'completed' : 'processing',
      sizeBytes: created.bytes ?? null,
      checksumSha256: created.sha256Hash ?? null,
      createdAt: created.createdAt,
      completedAt: created.completedAt ?? null,
    };
    return c.json(item, 202);
  } catch (error) {
    console.error('[Server Backups Create Error]:', error);
    return c.json({ error: 'Failed to create backup' }, 502);
  }
});

router.post('/:tenantId/servers/:id/backups/:backupId/download', async (c) => {
  const { client } = c.get('db');
  const ptero = c.get('ptero');
  const tenantId = c.req.param('tenantId');
  const r = await requireMember(c, tenantId);
  if (!r) return c.json({ error: 'Forbidden' }, 403);

  const id = c.req.param('id');
  const backupId = c.req.param('backupId');
  const srv = await getTenantServer(client, tenantId, id);
  if (!srv) return c.json({ error: 'Server not found' }, 404);

  try {
    const details = await ptero.getServerBackupDetails(srv.pteroIdentifier, backupId);
    if (!details.completedAt) {
      return c.json({ error: 'Backup not ready' }, 409);
    }
    const url = await ptero.getServerBackupDownloadUrl(srv.pteroIdentifier, backupId);
    return c.json({ url });
  } catch (error) {
    console.error('[Server Backups Download Error]:', error);
    return c.json({ error: 'Failed to generate download URL' }, 502);
  }
});

router.post('/:tenantId/servers/:id/backups/:backupId/cancel', async (c) => {
  return c.json({ error: 'Cancellation not supported' }, 501);
});

router.delete('/:tenantId/servers/:id/backups/:backupId', async (c) => {
  const { client } = c.get('db');
  const ptero = c.get('ptero');
  const tenantId = c.req.param('tenantId');
  const r = await requireMember(c, tenantId);
  if (!r) return c.json({ error: 'Forbidden' }, 403);

  const id = c.req.param('id');
  const backupId = c.req.param('backupId');
  const srv = await getTenantServer(client, tenantId, id);
  if (!srv) return c.json({ error: 'Server not found' }, 404);

  try {
    await ptero.deleteServerBackup(srv.pteroIdentifier, backupId);
    return c.json({ ok: true });
  } catch (error) {
    console.error('[Server Backups Delete Error]:', error);
    return c.json({ error: 'Failed to delete backup' }, 502);
  }
});

export default router;
