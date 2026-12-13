/**
 * Session-related helper functions
 */
import type { Context } from 'hono';
import { isIP } from 'node:net';
import type { AppEnv } from '../hono-env';

export interface SessionMetadata {
  ip: string | null;
  userAgent: string | null;
}

/**
 * Use the socket peer unless an operator explicitly trusts the forwarding proxy.
 */
export function extractIp(c: Context<AppEnv>): string | null {
  const peer = c.env?.remoteAddress;
  if (!c.get('config')?.server?.trustProxyHeaders) return peer && isIP(peer) ? peer : null;
  const candidate =
    c.req.header('cf-connecting-ip') ||
    c.req.header('x-real-ip') ||
    c.req.header('x-forwarded-for')?.split(',')[0]?.trim();
  return candidate && isIP(candidate) ? candidate : peer && isIP(peer) ? peer : null;
}

/**
 * Extracts User-Agent from request headers
 */
export function extractUserAgent(c: Context): string | null {
  return c.req.header('user-agent') || null;
}

/**
 * Extracts both IP and User-Agent from request
 */
export function extractSessionMetadata(c: Context<AppEnv>): SessionMetadata {
  return {
    ip: extractIp(c),
    userAgent: extractUserAgent(c),
  };
}
