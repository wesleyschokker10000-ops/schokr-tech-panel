/**
 * File management routes
 */
import { Hono } from 'hono';
import type { AppEnv } from '../../../lib/hono-env';
import { requireMember } from '../../../lib/servers/auth';
import { getTenantServer } from '../../../lib/servers/queries';
import { listServerFilesOptimized } from '../../../lib/ptero/direct-files';

const router = new Hono<AppEnv>();

router.get('/:tenantId/servers/:id/files', async (c) => {
  const { client } = c.get('db');
  const ptero = c.get('ptero');
  const tenantId = c.req.param('tenantId');
  const r = await requireMember(c, tenantId);
  if (!r) return c.json({ error: 'Forbidden' }, 403);

  const id = c.req.param('id');
  const srv = await getTenantServer(client, tenantId, id);
  if (!srv) return c.json({ error: 'Server not found' }, 404);

  const requestedPath = c.req.query('path') ?? '/';
  const directory = requestedPath || '/';

  try {
    const items = await listServerFilesOptimized(ptero, srv, directory);
    return c.json({ directory, items });
  } catch (e) {
    console.error('[Server Files List Error]:', e);
    return c.json({ error: 'Failed to list files' }, 502);
  }
});

router.get('/:tenantId/servers/:id/files/contents', async (c) => {
  const { client } = c.get('db');
  const ptero = c.get('ptero');
  const tenantId = c.req.param('tenantId');
  const r = await requireMember(c, tenantId);
  if (!r) return c.json({ error: 'Forbidden' }, 403);

  const id = c.req.param('id');
  const srv = await getTenantServer(client, tenantId, id);
  if (!srv) return c.json({ error: 'Server not found' }, 404);

  const filePath = c.req.query('path');
  if (!filePath) return c.json({ error: 'Missing file path' }, 400);

  try {
    const content = await ptero.getServerFileContents(srv.pteroIdentifier, filePath);
    return c.json({ path: filePath, content });
  } catch (e) {
    console.error('[Server File Contents Error]:', e);
    return c.json({ error: 'Failed to fetch file contents' }, 502);
  }
});

router.post('/:tenantId/servers/:id/files/directories', async (c) => {
  const { client } = c.get('db');
  const ptero = c.get('ptero');
  const tenantId = c.req.param('tenantId');
  const r = await requireMember(c, tenantId);
  if (!r) return c.json({ error: 'Forbidden' }, 403);

  const id = c.req.param('id');
  const srv = await getTenantServer(client, tenantId, id);
  if (!srv) return c.json({ error: 'Server not found' }, 404);

  const body: Record<string, unknown> = await c.req.json().catch(() => ({}));
  const parentPath = typeof body['path'] === 'string' ? body['path'] : '/';
  const name = String(body['name'] ?? '').trim();
  if (!name) return c.json({ error: 'Missing directory name' }, 400);

  try {
    await ptero.createServerDirectory(srv.pteroIdentifier, parentPath, name);
    return c.json({ ok: true });
  } catch (e) {
    console.error('[Server Files Create Directory Error]:', e);
    return c.json({ error: 'Failed to create directory' }, 502);
  }
});

router.post('/:tenantId/servers/:id/files/write', async (c) => {
  const { client } = c.get('db');
  const ptero = c.get('ptero');
  const tenantId = c.req.param('tenantId');
  const r = await requireMember(c, tenantId);
  if (!r) return c.json({ error: 'Forbidden' }, 403);

  const id = c.req.param('id');
  const srv = await getTenantServer(client, tenantId, id);
  if (!srv) return c.json({ error: 'Server not found' }, 404);

  const body: Record<string, unknown> = await c.req.json().catch(() => ({}));
  const path = typeof body['path'] === 'string' ? body['path'] : '';
  const content = typeof body['content'] === 'string' ? body['content'] : '';
  if (!path) return c.json({ error: 'Missing file path' }, 400);

  try {
    await ptero.writeServerFile(srv.pteroIdentifier, path, content);
    return c.json({ ok: true });
  } catch (e) {
    console.error('[Server Files Write Error]:', e);
    return c.json({ error: 'Failed to write file' }, 502);
  }
});

router.post('/:tenantId/servers/:id/files/delete', async (c) => {
  const { client } = c.get('db');
  const ptero = c.get('ptero');
  const tenantId = c.req.param('tenantId');
  const r = await requireMember(c, tenantId);
  if (!r) return c.json({ error: 'Forbidden' }, 403);

  const id = c.req.param('id');
  const srv = await getTenantServer(client, tenantId, id);
  if (!srv) return c.json({ error: 'Server not found' }, 404);

  const body: Record<string, unknown> = await c.req.json().catch(() => ({}));
  const paths = Array.isArray(body['paths']) ? (body['paths'] as unknown[]) : [];
  const stringPaths = paths.map((p) => (typeof p === 'string' ? p : '')).filter((p): p is string => !!p);
  if (stringPaths.length === 0) return c.json({ error: 'No paths provided' }, 400);

  try {
    await ptero.deleteServerFiles(srv.pteroIdentifier, stringPaths);
    return c.json({ ok: true });
  } catch (e) {
    console.error('[Server Files Delete Error]:', e);
    return c.json({ error: 'Failed to delete files' }, 502);
  }
});

router.post('/:tenantId/servers/:id/files/rename', async (c) => {
  const { client } = c.get('db');
  const ptero = c.get('ptero');
  const tenantId = c.req.param('tenantId');
  const r = await requireMember(c, tenantId);
  if (!r) return c.json({ error: 'Forbidden' }, 403);

  const id = c.req.param('id');
  const srv = await getTenantServer(client, tenantId, id);
  if (!srv) return c.json({ error: 'Server not found' }, 404);

  const body: Record<string, unknown> = await c.req.json().catch(() => ({}));
  const fromPath = typeof body['from'] === 'string' ? body['from'] : '';
  const toPath = typeof body['to'] === 'string' ? body['to'] : '';
  if (!fromPath || !toPath) return c.json({ error: 'Missing rename paths' }, 400);

  try {
    await ptero.renameServerPath(srv.pteroIdentifier, fromPath, toPath);
    return c.json({ ok: true });
  } catch (e) {
    console.error('[Server Files Rename Error]:', e);
    return c.json({ error: 'Failed to rename path' }, 502);
  }
});

router.post('/:tenantId/servers/:id/files/copy', async (c) => {
  const { client } = c.get('db');
  const ptero = c.get('ptero');
  const tenantId = c.req.param('tenantId');
  const r = await requireMember(c, tenantId);
  if (!r) return c.json({ error: 'Forbidden' }, 403);

  const id = c.req.param('id');
  const srv = await getTenantServer(client, tenantId, id);
  if (!srv) return c.json({ error: 'Server not found' }, 404);

  const body: Record<string, unknown> = await c.req.json().catch(() => ({}));
  const location = typeof body['location'] === 'string' ? body['location'] : '';
  if (!location) return c.json({ error: 'Missing location' }, 400);

  try {
    await ptero.duplicateServerPath(srv.pteroIdentifier, location);
    return c.json({ ok: true });
  } catch (e) {
    console.error('[Server Files Copy Error]:', e);
    return c.json({ error: 'Failed to copy files' }, 502);
  }
});

router.post('/:tenantId/servers/:id/files/compress', async (c) => {
  const { client } = c.get('db');
  const ptero = c.get('ptero');
  const tenantId = c.req.param('tenantId');
  const r = await requireMember(c, tenantId);
  if (!r) return c.json({ error: 'Forbidden' }, 403);

  const id = c.req.param('id');
  const srv = await getTenantServer(client, tenantId, id);
  if (!srv) return c.json({ error: 'Server not found' }, 404);

  const body: Record<string, unknown> = await c.req.json().catch(() => ({}));
  const root = typeof body['root'] === 'string' ? body['root'] : '/';
  const files = Array.isArray(body['files']) ? (body['files'] as unknown[]) : [];
  const stringFiles = files.map((p) => (typeof p === 'string' ? p : '')).filter((p): p is string => !!p);
  if (stringFiles.length === 0) return c.json({ error: 'No files to compress' }, 400);

  try {
    await ptero.compressServerPaths(srv.pteroIdentifier, root, stringFiles);
    return c.json({ ok: true });
  } catch (e) {
    console.error('[Server Files Compress Error]:', e);
    return c.json({ error: 'Failed to compress files' }, 502);
  }
});

router.post('/:tenantId/servers/:id/files/decompress', async (c) => {
  const { client } = c.get('db');
  const ptero = c.get('ptero');
  const tenantId = c.req.param('tenantId');
  const r = await requireMember(c, tenantId);
  if (!r) return c.json({ error: 'Forbidden' }, 403);

  const id = c.req.param('id');
  const srv = await getTenantServer(client, tenantId, id);
  if (!srv) return c.json({ error: 'Server not found' }, 404);

  const body: Record<string, unknown> = await c.req.json().catch(() => ({}));
  const root = typeof body['root'] === 'string' ? body['root'] : '/';
  const file = typeof body['file'] === 'string' ? body['file'] : '';
  if (!file) return c.json({ error: 'Missing archive file' }, 400);

  try {
    await ptero.decompressServerPath(srv.pteroIdentifier, root, file);
    return c.json({ ok: true });
  } catch (e) {
    console.error('[Server Files Decompress Error]:', e);
    return c.json({ error: 'Failed to decompress file' }, 502);
  }
});

router.get('/:tenantId/servers/:id/files/download', async (c) => {
  const { client } = c.get('db');
  const ptero = c.get('ptero');
  const tenantId = c.req.param('tenantId');
  const r = await requireMember(c, tenantId);
  if (!r) return c.json({ error: 'Forbidden' }, 403);

  const id = c.req.param('id');
  const srv = await getTenantServer(client, tenantId, id);
  if (!srv) return c.json({ error: 'Server not found' }, 404);

  const path = c.req.query('path');
  if (!path) return c.json({ error: 'Missing file path' }, 400);
  try {
    const url = await ptero.getFileDownloadUrl(srv.pteroIdentifier, path);
    return c.json({ url });
  } catch (e) {
    console.error('[Server Files Download URL Error]:', e);
    return c.json({ error: 'Failed to get download URL' }, 502);
  }
});

router.post('/:tenantId/servers/:id/files/uploads/url', async (c) => {
  const { client } = c.get('db');
  const ptero = c.get('ptero');
  const tenantId = c.req.param('tenantId');
  const r = await requireMember(c, tenantId);
  if (!r) return c.json({ error: 'Forbidden' }, 403);

  const id = c.req.param('id');
  const srv = await getTenantServer(client, tenantId, id);
  if (!srv) return c.json({ error: 'Server not found' }, 404);

  const body: Record<string, unknown> = await c.req.json().catch(() => ({}));
  const directory = typeof body['directory'] === 'string' ? body['directory'] : '/';

  try {
    // Pterodactyl's upload-url endpoint ignores its directory parameter. Wings
    // reads the destination from the signed URL's own directory query instead.
    const signedUrl = new URL(await ptero.getFileUploadUrl(srv.pteroIdentifier, directory));
    signedUrl.searchParams.set('directory', directory || '/');
    return c.json({ url: signedUrl.toString() });
  } catch (error) {
    console.error('[Server Files Upload URL Error]:', error);
    return c.json({ error: 'Failed to get upload URL' }, 502);
  }
});

export default router;
