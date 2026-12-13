/**
 * Authentication helper functions
 */
import type { Context } from 'hono';
import type { AppEnv } from '../hono-env';
import { verifyBearerSession } from './guards';

export interface SessionInfo {
  userId: string;
  id: string;
}

/**
 * Verifies the bearer token and returns session info
 * Returns null if unauthorized
 */
export async function requireAuth(c: Context<AppEnv>): Promise<SessionInfo | null> {
  return verifyBearerSession(c);
}
