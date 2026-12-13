/**
 * Registration helper functions
 */
import type { Context } from 'hono';
import type { AppEnv } from '../hono-env';
import { randomUUID, randomBytes } from 'node:crypto';
import { awardReferral } from '../rewards/referrals';
import { requireDiscordVerified } from '../discord-verification';

export interface TenantCreationResult {
  tenantId: string | null;
}

/**
 * Creates a default tenant for a new user
 */
export async function createDefaultTenant(
  c: Context<AppEnv>,
  userId: string,
  email: string,
  username: string,
): Promise<TenantCreationResult> {
  const { client } = c.get('db');
  const ptero = c.get('ptero');
  const crypto = c.get('crypto');
  const cfg = c.get('config');

  try {
    const pkgId = cfg.packages?.defaultPackage || 'default';
    const tenantId = randomUUID();

    await client`INSERT INTO tenants ${client([
      {
        id: tenantId,
        name: 'Default',
        ownerUserId: userId,
        packageId: pkgId,
        extraMemoryMb: 0,
        extraDiskMb: 0,
        extraCpuPercent: 0,
        extraServerSlots: 0,
      },
    ])}`;

    await client`INSERT INTO tenant_members ${client([
      {
        tenantId: tenantId,
        userId: userId,
        role: 'owner',
      },
    ])}`;

    const emailPat = `${tenantId}.${email}`;
    const usernamePat = `tenant_${tenantId.slice(0, 8)}`;
    const plain = randomBytes(14).toString('base64url').slice(0, 20);

    const created = await ptero.createUser({
      email: emailPat,
      username: usernamePat,
      first_name: username || 'Owner',
      last_name: 'Tenant',
      password: plain,
    });

    const encryptedPassword = crypto.encrypt(plain);
    await client`INSERT INTO tenant_ptero_accounts ${client([
      {
        tenantId: tenantId,
        pteroUserId: created.id,
        email: emailPat,
        encryptedPassword,
      },
    ])}`;

    return { tenantId };
  } catch (err) {
    console.error('[Auth] Tenant creation error:', err);
    return { tenantId: null };
  }
}

export interface ReferralProcessingInput {
  referralCode: string;
  userId: string;
  tenantId: string;
}

/** Store attribution at signup; an unverified account must not receive credits. */
export async function processReferralCode(
  c: Context<AppEnv>,
  { referralCode, userId }: ReferralProcessingInput,
): Promise<void> {
  const { client } = c.get('db');
  try {
    const code = referralCode.toString().toUpperCase().trim();
    const [referrer] = (await client`
      SELECT id FROM users WHERE referralCode = ${code} AND id <> ${userId} LIMIT 1
    `) as [{ id: string }?];
    if (!referrer) return;
    await client`UPDATE users SET referredByUserId = ${referrer.id} WHERE id = ${userId}`;
  } catch (e) {
    console.error('[Auth] Referral processing error:', e);
  }
}

/** Award a saved referral after the new account links a guild-member Discord ID. */
export async function finalizePendingReferral(c: Context<AppEnv>, userId: string): Promise<void> {
  const { client } = c.get('db');
  const cfg = c.get('config');
  const [user] = (await client`SELECT referredByUserId, createdAt FROM users WHERE id = ${userId} LIMIT 1`) as [
    { referredByUserId: string | null; createdAt: string }?,
  ];
  if (!user?.referredByUserId || Date.now() - new Date(user.createdAt).getTime() > 48 * 60 * 60 * 1000) return;
  const referrerId = user.referredByUserId;
  const referredVerified = await requireDiscordVerified(client, cfg, userId);
  if (!referredVerified.ok) return;
  // Existing payouts predate this guard. Reserve the identity if the account
  // links Discord later, without paying the referral a second time.
  const [existingAward] = await client`SELECT id FROM referrals WHERE referredUserId = ${userId} LIMIT 1`;
  if (existingAward) {
    await client.begin(async (tx) => {
      const [claimed] =
        await tx`SELECT discordId FROM referral_discord_claims WHERE discordId = ${referredVerified.discordId!} LIMIT 1`;
      if (!claimed)
        await tx`INSERT INTO referral_discord_claims (discordId, createdAt) VALUES (${referredVerified.discordId!}, ${new Date().toISOString()})`;
    });
    return;
  }
  const referrerVerified = await requireDiscordVerified(client, cfg, referrerId);
  if (!referrerVerified.ok) return;

  const award = await awardReferral(client, userId, referrerId, referredVerified.discordId!);

  if (award) {
    const broadcaster = c.get('sseBroadcaster');
    if (broadcaster) {
      for (const tenantId of [award.userTenantId, award.referrerTenantId]) {
        const [row] = await client`SELECT creditsCents FROM tenants WHERE id = ${tenantId} LIMIT 1`;
        try {
          broadcaster.broadcast({
            type: 'credits_updated',
            tenantId,
            data: { tenantId, balanceCents: Number(row?.creditsCents) || 0 },
          });
        } catch {}
      }
    }
  }
}
