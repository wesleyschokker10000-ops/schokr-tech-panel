/**
 * Shared helpers for auth route handlers
 */
import type { Context } from 'hono';
import type { AppEnv } from '../../lib/hono-env';
import { getCapConfig, isCapEnabled, verifyCap } from '../../lib/auth/cap';

export { zodErrorResponse } from '../../lib/schemas';

/** Request-body fields that may carry the CAP token (legacy names included). */
type CapTokenFields = {
  capToken?: unknown;
  'cap-token'?: unknown;
  token?: unknown;
};

/** Extracts the CAP token from a request body, accepting the legacy field names. */
export function getCapToken(body: unknown): string | undefined {
  const fields = body as CapTokenFields | null | undefined;
  return String(fields?.capToken || fields?.['cap-token'] || fields?.token || '').trim() || undefined;
}

/**
 * Verifies the CAP challenge when enabled.
 * Returns a 400 response on failure, or null when verification passes (or CAP is disabled).
 */
export async function verifyCapIfEnabled(c: Context<AppEnv>, body: unknown): Promise<Response | null> {
  if (!isCapEnabled(c)) return null;
  const cap = getCapConfig(c);
  const capToken = getCapToken(body);
  if (!capToken) {
    return c.json({ error: 'Security check required' }, 400);
  }
  const result = await verifyCap(String(cap.verifyUrl), String(cap.secretKey), capToken, c);
  if (!result.success) {
    return c.json({ error: result.error, details: result.details }, 400);
  }
  return null;
}
