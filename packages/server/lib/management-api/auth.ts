/**
 * Authentication utilities for management API routes
 */
import { createHash, timingSafeEqual } from 'node:crypto';
import type { Context } from 'hono';
import type { AppEnv } from '../hono-env';
import { getBearerToken } from '../auth/guards';

/**
 * Verify API key from Authorization header.
 * Returns { valid: true } if authorized, null otherwise.
 */
export async function requireApiKey(c: Context<AppEnv>) {
  const cfg = c.get('config');
  const apiKey = cfg?.api?.management?.apiKey;
  const key = String(apiKey || '').trim();
  if (
    !key ||
    key === 'default_insecure_key_change_in_production' ||
    key === 'CHANGE_ME_management_api_key' ||
    key.toUpperCase().startsWith('CHANGE_ME')
  ) {
    return null; // API key not configured
  }

  const token = getBearerToken(c);
  if (!token) {
    return null;
  }
  const tokenHash = createHash('sha256').update(token).digest();
  const keyHash = createHash('sha256').update(key).digest();
  if (!timingSafeEqual(tokenHash, keyHash)) {
    return null;
  }

  return { valid: true };
}
