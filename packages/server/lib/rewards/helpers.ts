import type { HeliaDBClient } from '../../db';
import type { SSEBroadcaster } from '../sse-broadcast';
import { afkAward, AFK_RATE_PER_MINUTE_CENTS } from '@heliactyl/economy';

/** UTC midnight is stable across server timezones and daylight-saving transitions. */
export function startOfTodayISO(): string {
  const now = new Date();
  now.setUTCHours(0, 0, 0, 0);
  return now.toISOString();
}

/** Presence is authoritative in SQL; Redis outages cannot change eligibility or multiply awards. */
export async function getGlobalAFKStats(client: HeliaDBClient) {
  const [row] = await client`SELECT COUNT(*) AS count FROM afk_sessions a JOIN users u ON u.id = a.userId
    JOIN tenant_members m ON m.userId = a.userId AND m.tenantId = a.tenantId
    WHERE a.expiresAt >= ${Date.now()} AND u.banned = FALSE AND u.economyLocked = FALSE`;
  const activeCount = Number(row.count);
  const partyMultiplier = Math.min(2, 1 + Math.max(0, activeCount - 3) * 0.1);
  return {
    activeCount,
    partyMultiplier,
    estimatedPerMinuteCents: Math.round(AFK_RATE_PER_MINUTE_CENTS * partyMultiplier),
  };
}

/** Broadcast only aggregate presence, without exposing account or wallet identities. */
export async function broadcastGlobalAfkStats(client: HeliaDBClient, broadcaster: SSEBroadcaster) {
  const stats = await getGlobalAFKStats(client);
  broadcaster.broadcast({ type: 'afk_stats', data: { ...stats, ratePerMinuteCents: AFK_RATE_PER_MINUTE_CENTS } });
}

export const calculateAward = afkAward;
