/**
 * Rewards Router
 * Daily rewards, AFK accrual, referral system, and leaderboard.
 */
import { Hono } from 'hono';
import type { AppEnv } from '../../lib/hono-env';
import type { ModuleManifest } from '../../../types/index';
import type { ServerModuleContext } from '../../lib/modules';

// Import route modules
import dailyRoutes from './routes/daily';
import afkRoutes from './routes/afk';
import referralRoutes from './routes/referral';
import leaderboardRoutes from './routes/leaderboard';
import halloweenRoutes from './routes/halloween';
import { HALLOWEEN_2026 } from '@heliactyl/types/halloween';

const router = new Hono<AppEnv>();

export const manifest: ModuleManifest = {
  name: 'Rewards',
  author: 'Schokr-Panel',
  targetVersion: '20.11.118',
  description: 'Daily rewards, AFK accrual, and leaderboard',
};

// Mount all route modules
router.route('/', dailyRoutes);
router.route('/', afkRoutes);
router.route('/', referralRoutes);
router.route('/', leaderboardRoutes);
router.route('/', halloweenRoutes);

const mod = {
  manifest,
  register: async (ctx: ServerModuleContext) => {
    const { client } = ctx.db;
    const [state] = await client`SELECT id FROM halloween_state WHERE id=${HALLOWEEN_2026.id}`;
    if (!state) {
      try {
        await client`INSERT INTO halloween_state ${client([{ id: HALLOWEEN_2026.id, revision: 0 }])}`;
      } catch (error) {
        if (!(await client`SELECT id FROM halloween_state WHERE id=${HALLOWEEN_2026.id}`).length) throw error;
      }
    }
    ctx.app.route('', router);
  },
};

export default mod;
