/**
 * Auth Module
 * Authentication (email/username/password) and bearer sessions
 */
import { Hono } from 'hono';
import type { ModuleManifest } from '../../../types/index';
import type { AppEnv } from '../../lib/hono-env';
import type { ServerModuleContext } from '../../lib/modules';

// Import route modules
import registerRouter from './routes/register';
import loginRouter from './routes/login';
import logoutRouter from './routes/logout';
import meRouter from './routes/me';
import discordRouter from './discord';
import altareOAuthRouter from './altare-oauth';
import sessionsRouter from './sessions';
import accountRouter from './account';
import auditRouter from './audit';

const manifest: ModuleManifest = {
  name: 'Auth',
  author: 'Schokr-Panel',
  targetVersion: '20.11.118',
  description: 'Authentication (email/username/password) and bearer sessions',
  dependencies: ['Core'],
};

const router = new Hono<AppEnv>();

// Mount auth routes
router.route('/register', registerRouter);
router.route('/login', loginRouter);
router.route('/logout', logoutRouter);
router.route('/me', meRouter);

const mod = {
  manifest,
  register: ({ app }: ServerModuleContext) => {
    // Sessions attached by bootstrap, available as c.get('sessions')
    app.route('/auth', router);
    app.route('/auth/discord', discordRouter);
    // Keep the optional provider API for existing mobile clients; local sign in does not use it.
    app.route('/auth/altare', altareOAuthRouter);
    app.route('/auth/sessions', sessionsRouter);
    app.route('/auth/account', accountRouter);
    app.route('/auth/audit', auditRouter);
  },
};

export default mod;
