/**
 * Utility functions for billing
 */
import type { Context } from 'hono';
import type { AppEnv } from '../hono-env';

/**
 * Extract origin from request headers
 */
export function getOriginFromRequest(c: Context<AppEnv>): string {
  const origin = c.req.header('origin');
  if (origin) return origin;
  const proto = c.req.header('x-forwarded-proto') || 'http';
  const host = c.req.header('x-forwarded-host') || c.req.header('host') || 'localhost';
  return `${proto}://${host}`;
}
