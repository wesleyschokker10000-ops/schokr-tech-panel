import { Hono } from 'hono';
import { serveStatic } from 'hono/bun';
import type { AppEnv } from './hono-env';

/**
 * Route groups that are part of the HTTP API surface. Used both to forward
 * non-/api-prefixed requests to the API sub-app and to keep the SPA static
 * rewriter from swallowing API paths. Single source of truth.
 */
export const API_ROUTE_PREFIXES = [
  '/auth',
  '/tenants',
  '/admin',
  '/user',
  '/core',
  '/storage/v1',
  '/storage/s3',
] as const;

/** Forward the non-/api-prefixed API route groups to the API sub-app. */
export function registerApiForwards(app: Hono<AppEnv>, api: Hono<AppEnv>): void {
  for (const prefix of API_ROUTE_PREFIXES) {
    app.all(`${prefix}/*`, (c, next) => {
      // Browser navigations need the SPA before it can restore the session.
      // JSON clients and all mutations still pass through the API guards.
      if (
        prefix === '/admin' &&
        ['GET', 'HEAD'].includes(c.req.method) &&
        c.req.header('Accept')?.includes('text/html')
      ) {
        return next();
      }
      return api.fetch(c.req.raw, c.env);
    });
  }
}

/** Serve the built frontend: landing page, static auth pages, SPA fallback. */
export function registerFrontend(app: Hono<AppEnv>, frontendPath: string): void {
  // Root serves the SPA directly via the index.html rewrite below; the client
  // shows Home (unauthenticated users see local sign in). No server-side
  // redirect so a refresh on Home stays on Home.

  // Auth pages (/login, /register) are handled by the React SPA — they fall
  // through to the index.html rewrite below like any other client route.

  // Serve all static assets from the dist folder root
  app.use(
    '*',
    serveStatic({
      root: frontendPath,
      rewriteRequestPath: (path) => {
        // For asset paths and files with extensions, serve directly
        if (path.includes('.') || path.startsWith('/assets')) {
          return path;
        }
        // Don't rewrite API and special routes
        const adminPage = path === '/admin' || path.startsWith('/admin/');
        if (path.startsWith('/api') || (!adminPage && API_ROUTE_PREFIXES.some((p) => path.startsWith(p)))) {
          return path;
        }
        // For routes without extensions, serve the React SPA
        return '/index.html';
      },
    }),
  );
}
