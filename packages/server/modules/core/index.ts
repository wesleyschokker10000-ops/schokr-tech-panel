import { Hono } from 'hono';
import type { ModuleManifest } from '../../../types/index';
import type { Context } from 'hono';
import type { AppEnv } from '../../lib/hono-env';
import type { ServerModuleContext } from '../../lib/modules';
import { requireAuth } from '../../lib/auth/auth';
import { publicProduct } from '../../lib/product';

const manifest: ModuleManifest = {
  name: 'Core',
  author: 'Schokr-Panel',
  targetVersion: '20.11.118',
  description: 'Core health and info routes',
};

const router = new Hono<AppEnv>();

/** Row shape for the /core/eggs listing (schema.yml `eggs` columns). */
export interface CoreEggListRow {
  eggId: number;
  name: string;
  dockerImage: string;
}

router.get('/health', (c: Context<AppEnv>) => c.json({ ok: true }));

router.get('/info', (c: Context<AppEnv>) => {
  const cfg = c.get('config') ?? {};
  return c.json({
    name: cfg.app?.name,
    version: cfg.app?.version,
    product: publicProduct(cfg),
  });
});

router.get('/locations', async (c: Context<AppEnv>) => {
  const cfg = c.get('config');
  const locations = cfg.locations || [];
  const locked = await c.get('db').client`SELECT locationId FROM location_access WHERE plusOnly = TRUE`;
  const ids = new Set(locked.map((row: { locationId: number }) => Number(row.locationId)));
  return c.json({ items: locations.map((location) => ({ ...location, plusOnly: ids.has(location.id) })) });
});

router.get('/eggs', async (c: Context<AppEnv>) => {
  const sess = await requireAuth(c);
  if (!sess) return c.json({ error: 'Unauthorized' }, 401);
  const { client } = c.get('db');
  const rows = (await client`SELECT eggId, name, dockerImage FROM eggs ORDER BY nestId, eggId`) as CoreEggListRow[];
  return c.json({ items: rows });
});

router.get('/nodes', async (c: Context<AppEnv>) => {
  const sess = await requireAuth(c);
  if (!sess) return c.json({ error: 'Unauthorized' }, 401);
  const ptero = c.get('ptero');
  const cfg = c.get('config');
  const locationSlug = c.req.query('location');

  try {
    const allNodes = await ptero.listNodes();

    // If location slug is provided, filter nodes by matching location ID
    if (locationSlug) {
      const location = (cfg?.locations || []).find((l) => l.slug === locationSlug);
      if (location) {
        const locationId = Number(location.id);
        const filteredNodes = allNodes.filter((node) => node.locationId === locationId);
        return c.json({ items: filteredNodes });
      }
    }

    return c.json({ items: allNodes });
  } catch (error) {
    console.error('[Nodes API Error]:', error);
    return c.json({ error: 'Failed to fetch nodes' }, 502);
  }
});

const mod = {
  manifest,
  register: ({ app }: ServerModuleContext) => {
    app.route('/core', router);
  },
};

export default mod;
