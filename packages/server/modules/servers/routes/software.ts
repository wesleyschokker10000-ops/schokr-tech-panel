import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../../../lib/hono-env';
import { AddonError } from '../../../lib/addons/catalog';
import { getTenantServer } from '../../../lib/servers/queries';
import { requireServerPermission } from '../../../lib/servers/auth';
import { installSoftware, softwareContext } from '../../../lib/software/service';
import { gameVersions, softwareBuilds } from '../../../lib/software/providers';
const router = new Hono<AppEnv>();
router.onError((error, c) => {
  if (error instanceof AddonError) return c.json({ error: error.message }, error.status);
  console.error('[Server Software]', error instanceof Error ? error.message : 'Request failed');
  return c.json({ error: 'Could not load or update server software. Please try again.' }, 502);
});
router.get('/:tenantId/servers/:id/software', async (c) => {
  const { client } = c.get('db');
  const srv = await getTenantServer(client, c.req.param('tenantId'), c.req.param('id'));
  if (!srv) return c.json({ error: 'Server not found' }, 404);
  return c.json((await softwareContext(client, c.get('ptero'), srv)).overview);
});
router.get('/:tenantId/servers/:id/software/:key/:resource', async (c) => {
  const { client } = c.get('db');
  const srv = await getTenantServer(client, c.req.param('tenantId'), c.req.param('id'));
  if (!srv) return c.json({ error: 'Server not found' }, 404);
  const ctx = await softwareContext(client, c.get('ptero'), srv);
  const key = c.req.param('key');
  if (!ctx.overview.choices.some((choice) => choice.key === key))
    throw new AddonError('This software is not available for this Minecraft edition.', 422);
  if (c.req.param('resource') === 'versions') return c.json({ items: await gameVersions(key) });
  if (c.req.param('resource') === 'builds') {
    const game = c.req.query('gameVersion') ?? '';
    if (!(await gameVersions(key)).includes(game)) throw new AddonError('Unsupported Minecraft version.', 422);
    return c.json({ items: await softwareBuilds(key, game) });
  }
  return c.json({ error: 'Not found' }, 404);
});
const selectionSchema = z.object({
  key: z.string().min(1).max(40),
  gameVersion: z.string().min(1).max(80),
  build: z.string().min(1).max(80),
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  confirmed: z.literal(true),
});
router.post('/:tenantId/servers/:id/software', async (c) => {
  const tenant = c.req.param('tenantId');
  const id = c.req.param('id');
  for (const permission of ['servers:startup', 'servers:settings', 'servers:power'] as const)
    if (!(await requireServerPermission(c, tenant, permission, { serverId: id })))
      return c.json({ error: 'Software installation requires startup, settings and power permissions.' }, 403);
  const parsed = selectionSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success)
    return c.json({ error: 'Choose software, a version and a build, then confirm installation.' }, 400);
  const { client } = c.get('db');
  const srv = await getTenantServer(client, tenant, id);
  if (!srv) return c.json({ error: 'Server not found' }, 404);
  return c.json(await installSoftware(client, c.get('ptero'), srv, parsed.data), 202);
});
export default router;
