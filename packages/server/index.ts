import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { HTTPException } from 'hono/http-exception';
import { WalletError } from './lib/wallet/service';
import type { MiddlewareHandler } from 'hono';
import { loadConfig } from './lib/config';
import { createHeliaDB } from './db';
import { createRedis } from './lib/redis';
import { createSessionService } from './lib/session';
import { loadModules, registerModules, type ServerModuleContext } from './lib/modules';
import type { ServerConfig } from '../types/index';
import type { AppEnv } from './lib/hono-env';
import { createDiscordProvider } from './lib/oauth/discord';
import { createAuditService } from './lib/audit';
import { createPteroClient } from './lib/ptero';
import { createCryptoService } from './lib/crypto';
import { ConsoleRelayManager } from './lib/console-relay';
import { createSSEBroadcaster } from './lib/sse-broadcast';
import { createUpdatesRouter } from './routes/updates';
import { createControlRouter } from './routes/control';
import { applyCors } from './lib/cors';
import { initializeAFKWorker } from './modules/rewards/worker';
import { createJobs } from './lib/jobs';
import { createAnalyticsCollector } from './lib/analytics/collector';
import { registerApiForwards, registerFrontend } from './lib/frontend';
import { publicProduct } from './lib/product';

export async function createApp(options?: { config?: ServerConfig; serve?: boolean }) {
  const config = options?.config ?? (await loadConfig());
  const { client, adapter, migrate } = await createHeliaDB(config);
  await migrate();
  const redis = await createRedis(config);
  const sessions = createSessionService(config, redis, { client });
  const audit = createAuditService({ client }, adapter);
  const ptero = createPteroClient(config);
  const crypto = createCryptoService(config.security.encryptionKey);

  // SSE broadcaster for real-time updates; one console relay for the app lifetime
  const sseBroadcaster = createSSEBroadcaster();
  const consoleRelay = new ConsoleRelayManager(sseBroadcaster, ptero);

  const app = new Hono<AppEnv>();
  const api = new Hono<AppEnv>();
  const handleError: Parameters<typeof app.onError>[0] = (error, c) => {
    if (error instanceof HTTPException) return error.res ?? c.json({ error: error.message }, error.status);
    if (error instanceof WalletError) return c.json({ error: error.message }, error.status);
    console.error('[API] Request failed:', error);
    return c.json({ error: 'The request could not be completed. Please try again.' }, 500);
  };
  app.onError(handleError);
  api.onError(handleError);

  // Determine if we're serving the built frontend
  const frontendPath = new URL('../client/dist', import.meta.url).pathname;
  const serveFrontend = await Bun.file(frontendPath + '/index.html').exists();
  console.log(
    serveFrontend
      ? `[Frontend] Serving built frontend from ${frontendPath}`
      : '[Frontend] Frontend dist not found, API only mode',
  );

  applyCors(app, config);

  // OAuth providers are created once at startup — no per-request state
  const discord = createDiscordProvider(config);
  const oauthProviders = { discord };

  // Bind core services on both the root app and the API sub-app: the
  // registerApiForwards path re-enters api.fetch with a fresh context.
  let server: ReturnType<typeof Bun.serve> | null = null;
  const bindContext: MiddlewareHandler<AppEnv> = async (c, next) => {
    c.set('config', config);
    c.set('db', { client, adapter });
    c.set('redis', redis);
    c.set('sessions', sessions);
    c.set('oauthProviders', oauthProviders);
    c.set('audit', audit);
    c.set('ptero', ptero);
    c.set('crypto', crypto);
    c.set('sseBroadcaster', sseBroadcaster);
    c.set('consoleRelay', consoleRelay);
    await next();
  };
  app.use('*', bindContext);
  api.use('*', bindContext);
  api.use('*', async (c, next) => {
    const path = c.req.path;
    // File uploads keep the streaming proxy's limit; JSON endpoints have bounded memory use.
    if (/\/servers\/[^/]+\/files\/upload$/.test(path)) return next();
    const maxSize = /\/auth\/(?:login|register|account\/(?:password|convert))(?:\/|$)/.test(path)
      ? 16 * 1024
      : /\/files(?:\/|$)/.test(path)
        ? 8 * 1024 * 1024
        : 2 * 1024 * 1024;
    return bodyLimit({ maxSize, onError: (context) => context.json({ error: 'Request body is too large' }, 413) })(
      c,
      next,
    );
  });

  const { modules } = await loadModules();
  const ctx: ServerModuleContext = {
    app: api,
    config,
    db: { client, adapter },
    redis,
  };
  await registerModules(modules, ctx);

  // Register updates and control routers BEFORE mounting API
  api.route('/core/updates', createUpdatesRouter());
  api.route('/core/control', createControlRouter());

  // Mount API under /api
  app.route('/api', api);

  // Serve runtime configuration
  app.get('/config.json', (c) => {
    const cap = config.security.cap ?? {};
    return c.json({
      apiBaseUrl: '/',
      developer: config.developer ?? false,
      discordOAuthEnabled: config.oauth?.discord?.enabled === true,
      locationFlags: config.locationFlags,
      product: publicProduct(config),
      cap: {
        enabled: Boolean(cap.enabled && cap.siteKey && cap.widgetApiEndpoint),
        siteKey: cap.siteKey || null,
        scriptUrl: cap.scriptUrl || null,
        widgetApiEndpoint: cap.widgetApiEndpoint || null,
      },
    });
  });

  // Expose API route groups at root for tests and clients expecting non-prefixed paths
  registerApiForwards(app, api);

  if (serveFrontend) {
    registerFrontend(app, frontendPath);
  } else {
    app.get('/', (c) => c.json({ name: config.app.name, version: config.app.version }));
  }

  // Background jobs: egg sync, server reconcile, snapshots, economy scan
  const scheduledJobs = createJobs({ config, client, ptero, audit });
  const analyticsCollector = createAnalyticsCollector({
    client,
    adapter,
    ptero,
    enabled: config.jobs?.enabled !== false,
  });
  if (options?.serve) analyticsCollector.start();
  const rewardsWorker = initializeAFKWorker({ config, db: { client, adapter }, broadcaster: sseBroadcaster });
  const jobs = {
    ...scheduledJobs,
    stop: async () => {
      await Promise.all([rewardsWorker.stop(), scheduledJobs.stop(), analyticsCollector.stop()]);
    },
  };
  jobs.start();

  if (options?.serve) {
    const port = config.server.port;
    const host = config.server.host;
    console.log(`[Schokr-Panel] Starting ${config.app.name} on ${host}:${port}`);

    server = Bun.serve({
      port,
      hostname: host,
      idleTimeout: 120, // 2 minutes idle timeout for long-running requests
      // Allow large bodies (~1.07 GB) through the proxy. Bun defaults to 128 MB;
      // raise it so the console is never the bottleneck for big file operations.
      maxRequestBodySize: 1100 * 1024 * 1024,
      fetch: (req, listener) => app.fetch(req, { remoteAddress: listener.requestIP(req)?.address }),
    });
  }

  const dispose = async () => {
    await jobs.stop();
    await consoleRelay.close();
    await server?.stop(true);
    await redis.close?.();
    await client.close();
  };
  return {
    app,
    config,
    db: { client, adapter },
    redis,
    sessions,
    server,
    jobs,
    services: { ptero, sseBroadcaster, consoleRelay, analyticsCollector },
    dispose,
  };
}

if (import.meta.main) {
  createApp({ serve: true })
    .then(({ dispose }) => {
      const shutdown = () => {
        void dispose()
          .then(() => process.exit(0))
          .catch((error: unknown) => {
            console.error('Shutdown failed:', error);
            process.exit(1);
          });
      };
      process.once('SIGTERM', shutdown);
      process.once('SIGINT', shutdown);
    })
    .catch((err) => {
      console.error('Failed to start server:', err);
      process.exit(1);
    });
}
