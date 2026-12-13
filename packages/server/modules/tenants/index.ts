/**
 * Tenants Router
 * Tenant lifecycle, membership, resources, and Pterodactyl account management.
 */
import { Hono } from 'hono';
import type { AppEnv } from '../../lib/hono-env';
import type { ModuleManifest } from '../../../types/index';
import type { ServerModuleContext } from '../../lib/modules';

// Import route modules
import coreRoutes from './routes/core';
import membersRoutes from './routes/members';
import passwordRoutes from './routes/password';
import auditRoutes from './routes/audit';
import walletRoutes from './routes/wallet';
import pocketsRoutes from './routes/pockets';
import rolesRoutes from './routes/roles';

import { requireAuth, requireTenantPermission } from '../../lib/tenants/auth';

const router = new Hono<AppEnv>();
router.use('/tenants/:tenantId/wallet/*', async (c, next) => {
  if (!(await requireAuth(c))) return c.json({ error: 'Unauthorized' }, 401);
  const permission =
    c.req.method === 'GET'
      ? 'wallet:view'
      : new URL(c.req.url).pathname.endsWith('/wallet/transfer')
        ? 'wallet:transfer'
        : 'wallet:manage';
  if (!(await requireTenantPermission(c, c.req.param('tenantId'), permission)))
    return c.json({ error: 'Forbidden' }, 403);
  await next();
});
router.use('/tenants/:tenantId/wallet', async (c, next) => {
  if (!(await requireAuth(c))) return c.json({ error: 'Unauthorized' }, 401);
  if (!(await requireTenantPermission(c, c.req.param('tenantId'), 'wallet:view')))
    return c.json({ error: 'Forbidden' }, 403);
  await next();
});

// [manifest] Metadata for the Tenants module.
export const manifest: ModuleManifest = {
  name: 'Tenants',
  author: 'Schokr-Panel',
  targetVersion: '20.11.118',
  description: 'Tenant management routes',
};

// Mount all route modules
router.route('/tenants', coreRoutes);
router.route('/tenants', membersRoutes);
router.route('/tenants', passwordRoutes);
router.route('/tenants', auditRoutes);
router.route('/tenants', walletRoutes);
router.route('/tenants', pocketsRoutes);
router.route('/tenants', rolesRoutes);

const mod = {
  manifest,
  register: ({ app }: ServerModuleContext) => {
    app.route('/', router);
  },
};

export default mod;
