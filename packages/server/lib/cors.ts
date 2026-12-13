import { Hono } from 'hono';
import { cors } from 'hono/cors';
import type { ServerConfig } from '../../types/index';
import type { AppEnv } from './hono-env';

type CorsConfig = NonNullable<ServerConfig['server']['cors']>;

const DEFAULT_ALLOW_METHOD_LIST = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'];
const DEFAULT_ALLOW_HEADER_LIST = ['Authorization', 'Content-Type'];
const DEFAULT_ALLOW_METHODS = DEFAULT_ALLOW_METHOD_LIST.join(',');
const DEFAULT_ALLOW_HEADERS = DEFAULT_ALLOW_HEADER_LIST.join(',');

/**
 * Resolve the Access-Control-Allow-Origin value for a request origin.
 * Exported for testability.
 */
export function makeOriginResolver(corsCfg: CorsConfig): (origin?: string) => string {
  const configured = corsCfg.origins ?? [];
  return (origin?: string): string => {
    if (configured.includes('*')) return '*';
    if (!origin) return '';
    if (configured.includes(origin)) return origin;
    // Hardcoded allowlist applies only when no origins are configured.
    if (configured.length === 0) {
      try {
        const hostname = new URL(origin).hostname.toLowerCase();
        if (hostname === 'altare.sh' || hostname.endsWith('.altare.sh')) return origin;
      } catch {}
    }
    return '';
  };
}

/**
 * Apply the app's CORS handling: an explicit OPTIONS preflight handler,
 * the hono/cors middleware, and a post-hoc header-stamping middleware so
 * responses produced outside hono/cors (static files, forwards) still carry
 * the headers. All three intentionally share one origin resolver.
 */
export function applyCors(app: Hono<AppEnv>, config: ServerConfig): void {
  const corsCfg = config.server.cors;
  if (!corsCfg) return;
  const isAllowedOrigin = makeOriginResolver(corsCfg);

  const allowHeaders =
    Array.isArray(corsCfg.allowHeaders) && corsCfg.allowHeaders.length > 0
      ? corsCfg.allowHeaders.join(',')
      : DEFAULT_ALLOW_HEADERS;

  app.options('*', (c) => {
    const allowed = isAllowedOrigin(c.req.header('origin'));
    if (allowed) {
      c.header('Access-Control-Allow-Origin', allowed);
      c.header('Access-Control-Allow-Credentials', corsCfg.allowCredentials ? 'true' : 'false');
      c.header('Access-Control-Allow-Methods', DEFAULT_ALLOW_METHODS);
      c.header('Access-Control-Allow-Headers', allowHeaders);
      c.header('Vary', 'Origin, Access-Control-Request-Headers');
    }
    return c.body(null, 204);
  });

  app.use(
    '*',
    cors({
      origin: (origin) => isAllowedOrigin(origin),
      allowMethods: corsCfg.allowMethods || DEFAULT_ALLOW_METHOD_LIST,
      allowHeaders: corsCfg.allowHeaders || DEFAULT_ALLOW_HEADER_LIST,
      credentials: corsCfg.allowCredentials,
    }),
  );

  app.use('*', async (c, next) => {
    await next();
    const allowed = isAllowedOrigin(c.req.header('origin'));
    if (!allowed) return;
    c.header('Access-Control-Allow-Origin', allowed);
    c.header('Access-Control-Allow-Credentials', corsCfg.allowCredentials ? 'true' : 'false');
    c.header('Access-Control-Allow-Methods', DEFAULT_ALLOW_METHODS);
    c.header('Access-Control-Allow-Headers', allowHeaders);
    c.header('Vary', 'Origin, Access-Control-Request-Headers');
  });
}
