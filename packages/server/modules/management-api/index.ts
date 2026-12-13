/**
 * Management API Module
 * Provides REST API endpoints for credit management and account operations
 * Secured with API key authentication from config.yml
 */
import { Hono } from 'hono';
import type { AppEnv } from '../../lib/hono-env';
import type { ModuleManifest } from '../../../types/index';
import type { ServerModuleContext } from '../../lib/modules';
import { requireApiKey } from '../../lib/management-api/auth';

// Import route modules
import balanceRoutes from './routes/balance';
import creditsRoutes from './routes/credits';
import analyticsRoutes from './routes/analytics';
import transfersRoutes from './routes/transfers';

const router = new Hono<AppEnv>();

export const manifest: ModuleManifest = {
  name: 'Management API',
  author: 'Schokr-Panel',
  targetVersion: '20.11.118',
  description: 'External credit management and account operations API',
};

// API key guard for every management route
router.use('*', async (c, next) => {
  if (!(await requireApiKey(c))) return c.json({ error: 'Unauthorized' }, 401);
  await next();
});

// Mount all route modules
router.route('/', balanceRoutes);
router.route('/', creditsRoutes);
router.route('/', analyticsRoutes);
router.route('/', transfersRoutes);

const mod = {
  manifest,
  register: ({ app }: ServerModuleContext) => {
    app.route('/management', router);
  },
};

export default mod;
