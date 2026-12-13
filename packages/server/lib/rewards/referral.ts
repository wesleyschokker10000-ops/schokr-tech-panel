/**
 * Referral code utilities
 */
import { randomBytes } from 'node:crypto';
import type { HeliaDBClient } from '../../db';

/**
 * Generate or get referral code for a user
 */
export async function getOrCreateReferralCode(client: HeliaDBClient, userId: string): Promise<string> {
  const [user] = (await client`SELECT referralCode FROM users WHERE id = ${userId} LIMIT 1`) as [
    { referralCode: string | null }?,
  ];
  if (user?.referralCode) return user.referralCode;

  // Generate a unique referral code (8 characters, alphanumeric)
  let code = '';
  let exists = true;
  while (exists) {
    code = randomBytes(4).toString('base64url').slice(0, 8).toUpperCase();
    const [existing] = (await client`SELECT id FROM users WHERE referralCode = ${code} LIMIT 1`) as [{ id: string }?];
    exists = !!existing;
  }

  await client`UPDATE users SET referralCode = ${code} WHERE id = ${userId}`;
  return code;
}
