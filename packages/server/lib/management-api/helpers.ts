/**
 * Helper utilities for management API
 */
import { findUserByTag } from '../users/profile';
import { MAX_BALANCE_CENTS } from '@heliactyl/economy';
import type { AppEnv } from '../hono-env';

/**
 * Find tenant by ID or handle (wallet address).
 * Returns tenant record or null if not found.
 */
export async function findTenant(client: AppEnv['Variables']['db']['client'], identifier: string) {
  // Try as UUID first
  const [byId] =
    await client`SELECT id, name, creditsCents, ownerUserId, handle FROM tenants WHERE id = ${identifier} LIMIT 1`;
  if (byId) return byId;

  // Try as handle (wallet address)
  const [byHandle] =
    await client`SELECT id, name, creditsCents, ownerUserId, handle FROM tenants WHERE handle = ${identifier} LIMIT 1`;
  if (byHandle) return byHandle;
  const user = await findUserByTag(client, identifier);
  if (!user) return null;
  const [owned] =
    await client`SELECT id, name, creditsCents, ownerUserId, handle FROM tenants WHERE ownerUserId = ${user.id} ORDER BY createdAt ASC, id ASC LIMIT 1`;
  return owned ?? null;
}

/**
 * Validate that creditsCents is a valid integer.
 */
export function validateCreditsCents(creditsCents: unknown, allowNegative = true): { valid: boolean; error?: string } {
  if (creditsCents === undefined) {
    return { valid: false, error: 'creditsCents is required' };
  }

  if (typeof creditsCents !== 'number' || !Number.isSafeInteger(creditsCents) || creditsCents > MAX_BALANCE_CENTS) {
    return { valid: false, error: 'creditsCents must be an integer' };
  }

  if (!allowNegative && creditsCents <= 0) {
    return { valid: false, error: 'creditsCents must be a positive integer' };
  }

  return { valid: true };
}
