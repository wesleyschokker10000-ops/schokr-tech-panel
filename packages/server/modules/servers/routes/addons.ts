import { Hono, type Context } from 'hono';
import type { AppEnv } from '../../../lib/hono-env';
import type { AddonSoftware } from '@heliactyl/types/addons';
import { getTenantServer } from '../../../lib/servers/queries';
import { AddonError, catalog, catalogId, project, versions } from '../../../lib/addons/catalog';
import { AddonNode, environment, GAME_VERSION, inventory, locked, safeJarName } from '../../../lib/addons/server';
import { buildPlan, install, uninstall } from '../../../lib/addons/installer';

const router = new Hono<AppEnv>();
router.onError((error, c) => {
  if (error instanceof AddonError) return c.json({ error: error.message }, error.status);
  console.error('[Server Add-ons]', error instanceof Error ? error.message : 'Request failed');
  return c.json({ error: 'The add-on operation could not be completed. Refresh and try again.' }, 502);
});
async function context(c: Context<AppEnv>) {
  const { client } = c.get('db');
  const ptero = c.get('ptero');
  const srv = await getTenantServer(client, c.req.param('tenantId')!, c.req.param('id')!);
  if (!srv) throw new AddonError('Server not found.', 404);
  const [egg] = await client`SELECT name FROM eggs WHERE eggId = ${srv.eggId} LIMIT 1`;
  const result = await environment(ptero, srv, String(egg?.name ?? ''));
  return { srv, ptero, ...result };
}
function requireSoftware(sw: AddonSoftware | null, kind: string | undefined) {
  if (!sw || kind !== sw.kind) throw new AddonError('This server software does not support this add-on type.', 422);
  return sw;
}
function gameVersion(sw: AddonSoftware, requested: string | undefined) {
  if (requested && !GAME_VERSION.test(requested)) throw new AddonError('Choose a valid Minecraft version.');
  if (sw.gameVersion && requested && sw.gameVersion !== requested)
    throw new AddonError('The Minecraft version does not match the server startup settings.', 422);
  const game = sw.gameVersion ?? requested;
  if (!game)
    throw new AddonError(
      'Select the Minecraft version installed on this server before browsing compatible add-ons.',
      422,
    );
  return game;
}
router.get('/:tenantId/servers/:id/addons/environment', async (c) => {
  const { software } = await context(c);
  return c.json({ software, state: 'unknown' });
});
router.get('/:tenantId/servers/:id/addons/search', async (c) => {
  const ctx = await context(c);
  const sw = requireSoftware(ctx.software, c.req.query('kind'));
  const game = gameVersion(sw, c.req.query('gameVersion'));
  const query = (c.req.query('q') ?? '').slice(0, 120);
  const sort = c.req.query('sort') ?? 'downloads';
  if (!['relevance', 'downloads', 'updated', 'newest'].includes(sort)) throw new AddonError('Invalid sort.');
  const offset = Number(c.req.query('offset') ?? 0);
  if (!Number.isInteger(offset) || offset < 0 || offset > 10000) throw new AddonError('Invalid page.');
  const category = c.req.query('category') ?? '';
  if (category && !['optimization', 'utility', 'adventure', 'technology', 'worldgen', 'management'].includes(category))
    throw new AddonError('Invalid category.');
  const facets = [
    sw.loaders.map((l) => `categories:${l}`),
    [`versions:${game}`],
    ['server_side!=unsupported'],
    ...(category ? [[`categories:${category}`]] : []),
  ];
  const q = new URLSearchParams({
    query,
    index: sort,
    offset: String(offset),
    limit: '20',
    facets: JSON.stringify(facets),
  });
  const data = await catalog<{ hits: Record<string, unknown>[]; total_hits: number }>(`/search?${q}`);
  return c.json({ items: data.hits.map(project), total: data.total_hits });
});
router.get('/:tenantId/servers/:id/addons/versions/:project', async (c) => {
  const ctx = await context(c);
  const sw = requireSoftware(ctx.software, c.req.query('kind'));
  return c.json({ items: await versions(c.req.param('project'), sw, gameVersion(sw, c.req.query('gameVersion'))) });
});
router.get('/:tenantId/servers/:id/addons/installed', async (c) => {
  const ctx = await context(c);
  const sw = requireSoftware(ctx.software, c.req.query('kind'));
  const node = await AddonNode.connect(ctx.ptero, ctx.srv);
  return c.json(await locked(ctx.srv.id, () => inventory(node, sw)));
});
router.post('/:tenantId/servers/:id/addons/game-version', async (c) => {
  const body: unknown = await c.req.json().catch(() => null);
  const value = body && typeof body === 'object' && 'gameVersion' in body ? body.gameVersion : undefined;
  if (typeof value !== 'string' || !GAME_VERSION.test(value)) throw new AddonError('Choose a valid Minecraft version.');
  const ctx = await context(c);
  if (!ctx.software) throw new AddonError('This server does not support Minecraft add-ons.', 422);
  const { client } = c.get('db');
  await client`UPDATE servers SET addonMinecraftVersion = ${value}, addonStartupFingerprint = ${ctx.startupFingerprint} WHERE id = ${ctx.srv.id} AND tenantId = ${ctx.srv.tenantId}`;
  return c.json({ software: { ...ctx.software, gameVersion: value }, state: 'unknown' });
});
router.post('/:tenantId/servers/:id/addons/:action', async (c) => {
  const action = c.req.param('action');
  if (!['plan', 'install', 'uninstall'].includes(action)) throw new AddonError('Not found.', 404);
  const input: unknown = await c.req.json().catch(() => null);
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new AddonError('Invalid request body.');
  const body = input as Record<string, unknown>;
  const ctx = await context(c);
  const sw = requireSoftware(ctx.software, String(body.kind));
  const node = await AddonNode.connect(ctx.ptero, ctx.srv);
  return locked(ctx.srv.id, async () => {
    const installed = await inventory(node, sw);
    if (action === 'uninstall') {
      const filename = String(body.filename ?? '');
      if (!safeJarName(filename)) throw new AddonError('Invalid JAR filename.');
      return c.json(await uninstall(node, sw, installed, filename));
    }
    const game = gameVersion(sw, typeof body.gameVersion === 'string' ? body.gameVersion : undefined);
    const versionId = String(body.versionId ?? '');
    catalogId(versionId);
    const plan = await buildPlan(versionId, sw, game, installed);
    if (action === 'plan') return c.json(plan);
    // Bind confirmation to the exact dependency versions reviewed in the sheet.
    const expected = Array.isArray(body.expectedVersions) ? body.expectedVersions.map(String).toSorted() : [];
    if (JSON.stringify(expected) !== JSON.stringify(plan.versions.map((v) => v.id).toSorted()))
      throw new AddonError('The installation plan changed. Review the versions again.', 409);
    return c.json(await install(node, sw, plan, installed));
  });
});
export default router;
