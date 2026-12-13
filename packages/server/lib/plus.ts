import type { HeliaDBClient } from '../db';
import type { PackageResources, ServerConfig } from '../../types/index';
import { getPackageResources } from './resources';

export const PLUS = {
  priceUsdCents: 799,
  memoryMb: 4096,
  diskMb: 20480,
  cpuPercent: 100,
  serverSlots: 2,
  snapshots: 20,
  allocationsPerServer: 10,
  afkMultiplier: 1.3,
  storeMultiplier: 0.8,
} as const;

export function subscriptionActive(row: { status?: unknown; paidUntil?: unknown } | undefined, now = Date.now()) {
  return (
    !!row && ['active', 'past_due'].includes(String(row.status)) && new Date(String(row.paidUntil)).getTime() > now
  );
}
export async function getTeamPlan(client: HeliaDBClient, tenantId: string) {
  const [row] = await client`SELECT * FROM team_subscriptions WHERE tenantId = ${tenantId}`;
  return {
    plus: subscriptionActive(row),
    status: String(row?.status || 'inactive'),
    paidUntil: row?.paidUntil ? String(row.paidUntil) : null,
    cancelAtPeriodEnd: !!row?.cancelAtPeriodEnd,
    benefits: PLUS,
  };
}
export async function getTeamPackage(
  client: HeliaDBClient,
  config: ServerConfig,
  tenantId: string,
  packageId: string,
): Promise<PackageResources> {
  const pkg = getPackageResources(config, packageId);
  if (!(await getTeamPlan(client, tenantId)).plus) return pkg;
  return {
    ...pkg,
    memoryMb: pkg.memoryMb + PLUS.memoryMb,
    diskMb: pkg.diskMb + PLUS.diskMb,
    cpuPercent: pkg.cpuPercent + PLUS.cpuPercent,
    serverSlots: pkg.serverSlots + PLUS.serverSlots,
  };
}
export async function locationRequiresPlus(client: HeliaDBClient, locationId: number) {
  const [row] = await client`SELECT plusOnly FROM location_access WHERE locationId = ${locationId}`;
  return !!row?.plusOnly;
}
export async function snapshotPool(client: HeliaDBClient, tenantId: string) {
  // Adopt old purchased server slots once. Base slots become shared; paid slots are never lost.
  await client`INSERT INTO team_snapshot_pools (tenantId, slots) SELECT ${tenantId}, 3 + COALESCE(SUM(CASE WHEN snapshotSlots > 3 THEN snapshotSlots - 3 ELSE 0 END), 0) FROM servers WHERE tenantId = ${tenantId} ON CONFLICT(tenantId) DO NOTHING`;
  const [row] = await client`SELECT slots FROM team_snapshot_pools WHERE tenantId = ${tenantId}`;
  const plus = (await getTeamPlan(client, tenantId)).plus;
  const [usage] =
    await client`SELECT COUNT(*) AS count FROM team_snapshots WHERE tenantId = ${tenantId} AND status != 'failed'`;
  return { limit: Math.max(Number(row?.slots || 3), plus ? PLUS.snapshots : 0), used: Number(usage?.count || 0), plus };
}
