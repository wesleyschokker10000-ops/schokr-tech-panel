import { HTTPException } from 'hono/http-exception';
import type { HeliaDBClient } from '../db';
export const featureNames = [
  'registrations',
  'serverCreation',
  'serverTransfers',
  'afk',
  'dailyRewards',
  'referrals',
  'walletTransfers',
  'storePurchases',
  'creditPurchases',
] as const;
export type PlatformFeature = (typeof featureNames)[number];
export async function featurePause(client: HeliaDBClient, feature: PlatformFeature, scope = 'global') {
  const rows =
    await client`SELECT scope,message FROM platform_controls WHERE feature=${feature} AND paused=TRUE AND (scope='global' OR scope=${scope})`;
  return rows.find((r: { scope: string }) => r.scope === 'global') ?? rows[0] ?? null;
}
export async function requireFeature(client: HeliaDBClient, feature: PlatformFeature, scope = 'global') {
  const pause = await featurePause(client, feature, scope);
  if (pause) throw new HTTPException(503, { message: String(pause.message) });
}
