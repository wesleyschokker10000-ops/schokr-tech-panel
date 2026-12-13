import { createHash } from 'node:crypto';
import type { HeliaDBClient } from '../../db';
import { canonicalizeEmail } from './email';
import { WalletError } from '../wallet/service';

/** Reserve normalized identities in the same transaction as a signup or account change. */
export async function reserveAccountIdentities(
  tx: HeliaDBClient,
  userId: string,
  fields: { email?: string; username?: string },
) {
  for (const kind of ['email', 'username'] as const) {
    const raw = fields[kind];
    if (raw === undefined) continue;
    const value = kind === 'email' ? canonicalizeEmail(raw) : raw.toLowerCase();
    const matches =
      kind === 'email'
        ? await tx`SELECT id FROM users WHERE id <> ${userId} AND (emailCanonical = ${value} OR lower(email) = ${raw.toLowerCase()}) LIMIT 1`
        : await tx`SELECT id FROM users WHERE id <> ${userId} AND lower(username) = ${value} LIMIT 1`;
    if (matches.length) throw new WalletError('Email or username already in use', 409);
    const id = createHash('sha256').update(`${kind}:${value}`).digest('hex');
    await tx`DELETE FROM auth_identity_keys WHERE userId = ${userId} AND kind = ${kind}`;
    try {
      await tx`INSERT INTO auth_identity_keys ${tx([{ id, userId, kind }])}`;
    } catch (error) {
      if (/unique|duplicate/i.test(String(error))) throw new WalletError('Email or username already in use', 409);
      throw error;
    }
  }
}
