/**
 * Billing Module
 * Credits purchases via Stripe
 */
import { Hono } from 'hono';
import type { AppEnv } from '../../lib/hono-env';
import type { ModuleManifest } from '../../../types/index';
import type { ServerModuleContext } from '../../lib/modules';

// Import route modules
import stripeConfigRoutes from './routes/stripe-config';
import checkoutRoutes from './routes/checkout';
import purchasesRoutes from './routes/purchases';
import webhookRoutes from './routes/webhook';

import extraRoutes from './routes/extras';
import planRoutes from './routes/plan';

const router = new Hono<AppEnv>();

export const manifest: ModuleManifest = {
  name: 'Billing',
  author: 'Schokr-Panel',
  targetVersion: '20.11.118',
  description: 'Credits purchases via Stripe',
};

// Mount all route modules
router.route('/', planRoutes);
router.route('/', extraRoutes);
router.route('/', stripeConfigRoutes);
router.route('/', checkoutRoutes);
router.route('/', purchasesRoutes);

const mod = {
  manifest,
  register: ({ app }: ServerModuleContext) => {
    app.route('/tenants', router);
    app.route('/billing', webhookRoutes);
  },
};

export default mod;
