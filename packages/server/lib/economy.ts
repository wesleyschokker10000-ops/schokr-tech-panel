import type { Context } from 'hono';
import type { AppEnv } from './hono-env';
import { createHash } from 'node:crypto';
import { economySignals } from '@heliactyl/economy';

export const MAX_REASONABLE_BALANCE_CENTS = 20_000 * 100;
export const MAX_EARNED_WINDOW_CENTS = 5_000 * 100;
export const EARNED_WINDOW_MINUTES = 15;
export const FUNNEL_DISTINCT_SENDERS = 8;

/** Record reviewable signals. Legitimate gifts, purchases, and rewards are never destroyed by heuristics. */
export async function runEconomyAbuseScan(client: AppEnv['Variables']['db']['client']) {
  const now = new Date();
  const since = new Date(now.getTime() - EARNED_WINDOW_MINUTES * 60_000).toISOString();
  const rows = await client`SELECT tenantId,
    COALESCE(SUM(CASE WHEN source IN ('daily_reward', 'referral_reward', 'afk_reward') AND amountCents > 0 THEN amountCents ELSE 0 END), 0) AS inflow,
    COUNT(DISTINCT CASE WHEN type = 'transfer' AND amountCents > 0 THEN counterpartyTenantId END) AS senders
    FROM wallet_transactions WHERE createdAt >= ${since} GROUP BY tenantId`;
  let reviewsCreated = 0;
  for (const row of rows) {
    for (const signal of economySignals(Number(row.inflow), Number(row.senders))) {
      const id = createHash('sha256')
        .update(`${row.tenantId}:${signal}:${Math.floor(now.getTime() / 900_000)}`)
        .digest('hex');
      const result = await client.begin(async (handle) => {
        const tx = handle as typeof client;
        const [existing] = await tx`SELECT id FROM economy_reviews WHERE id = ${id}`;
        if (existing) return false;
        await tx`INSERT INTO economy_reviews ${tx([
          {
            id,
            tenantId: String(row.tenantId),
            signal,
            evidence: JSON.stringify({ inflowCents: Number(row.inflow), distinctSenders: Number(row.senders) }),
            createdAt: now.toISOString(),
          },
        ])}`;
        return true;
      });
      if (result) reviewsCreated++;
    }
  }
  return { lockedUsers: 0, resetTenants: 0, bannedUsers: 0, reviewsCreated };
}

/** Apply explicit account restrictions without treating a valid credit balance as evidence of abuse. */
export async function checkEconomyEligibility(c: Context<AppEnv>, userId: string) {
  const { client } = c.get('db');
  const [user] =
    await client`SELECT economyLocked, economyLockReason, banned, discordId, isAdmin FROM users WHERE id = ${userId}`;
  if (!user || user.banned) return { allowed: false, error: 'Account is unavailable' };
  if (c.get('config').oauth?.discord?.enabled && !user.isAdmin && !user.discordId) {
    return { allowed: false, error: 'Link your Discord account to use the economy.' };
  }
  if (user.economyLocked)
    return { allowed: false, error: user.economyLockReason || 'Account requires an economy review' };
  return { allowed: true };
}
