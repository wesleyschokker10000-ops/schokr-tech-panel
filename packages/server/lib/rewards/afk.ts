import { getTeamPlan } from '../plus';
import { requireFeature, featurePause } from '../features';
import { afkAward, AFK_INTERVAL_MS, AFK_PRESENCE_TTL_MS } from '@heliactyl/economy';
import type { HeliaDBClient } from '../../db';
import { loadTenantAccess, hasTenantPermission } from '../tenants/rbac';
import { rewardIdentity } from './daily';
import { changeWalletBalance, WalletError } from '../wallet/service';

/** A single durable presence row per identity prevents parallel tabs or teams multiplying earnings. */
export async function startAfk(client: HeliaDBClient, userId: string, tenantId: string, now = Date.now()) {
  return client.begin(async (handle) => {
    const tx = handle as HeliaDBClient;
    await requireFeature(tx, 'afk');
    const identityKey = await rewardIdentity(tx, userId);
    await tx`DELETE FROM afk_sessions WHERE expiresAt < ${now}`;
    const [existing] =
      await tx`SELECT userId FROM afk_sessions WHERE userId = ${userId} OR identityKey = ${identityKey}`;
    if (existing) throw new WalletError('You already have an AFK connection active', 409);
    await tx`INSERT INTO afk_sessions ${tx([{ userId, tenantId, identityKey, expiresAt: now + AFK_PRESENCE_TTL_MS, lastAwardAt: now }])}`;
    return { ok: true };
  });
}

/** Heartbeats refresh only a live session belonging to this user and team. */
export async function heartbeatAfk(client: HeliaDBClient, userId: string, tenantId: string, now = Date.now()) {
  await rewardIdentity(client, userId);
  const result = await client`UPDATE afk_sessions SET expiresAt = ${now + AFK_PRESENCE_TTL_MS}
    WHERE userId = ${userId} AND tenantId = ${tenantId} AND expiresAt >= ${now}`;
  if (!Number(result.count)) throw new WalletError('No active AFK connection');
  return { ok: true };
}

/** Award each eligible minute and its history together; simultaneous workers cannot claim it twice. */
export async function accrueAfk(client: HeliaDBClient, now = Date.now(), requireDiscord = false) {
  if (await featurePause(client, 'afk')) return 0;
  const active = await client`SELECT a.userId, a.tenantId, a.identityKey, a.lastAwardAt, a.expiresAt FROM afk_sessions a
    JOIN users u ON u.id = a.userId JOIN tenant_members m ON m.userId = a.userId AND m.tenantId = a.tenantId
    WHERE a.expiresAt >= ${now} AND u.banned = FALSE AND u.economyLocked = FALSE
      AND (${!requireDiscord} OR u.discordId IS NOT NULL OR u.isAdmin = TRUE)`;
  const baseAmount = afkAward(active.length);
  let awarded = 0;
  for (const session of active) {
    const won = await client.begin(async (handle) => {
      const tx = handle as HeliaDBClient;
      const [user] = await tx`SELECT banned, economyLocked, discordId, isAdmin FROM users WHERE id = ${session.userId}`;
      const member = await loadTenantAccess(tx, String(session.tenantId), String(session.userId));
      if (!user || user.banned || user.economyLocked || !hasTenantPermission(member, 'rewards:view')) return false;
      if (requireDiscord && !user.discordId && !user.isAdmin) return false;
      const claim = await tx`UPDATE afk_sessions SET lastAwardAt = ${now}
        WHERE userId = ${session.userId} AND tenantId = ${session.tenantId}
          AND lastAwardAt <= ${now - AFK_INTERVAL_MS} AND expiresAt >= ${now}`;
      if (!Number(claim.count)) return false;
      const amountCents = Math.round(baseAmount * ((await getTeamPlan(tx, String(session.tenantId))).plus ? 1.3 : 1));
      const period = String(Math.floor(now / AFK_INTERVAL_MS));
      await tx`INSERT INTO reward_claims ${tx([
        {
          claimKey: `afk:${session.identityKey}:${period}`,
          identityKey: session.identityKey,
          rewardType: 'afk',
          period,
          userId: session.userId,
          tenantId: session.tenantId,
          amountCents,
          streak: 0,
          createdAt: new Date(now).toISOString(),
        },
      ])}`;
      await changeWalletBalance(tx, {
        tenantId: session.tenantId,
        amountCents,
        source: 'afk_reward',
        description: 'AFK reward',
      });
      return true;
    });
    if (won) awarded++;
  }
  return awarded;
}
