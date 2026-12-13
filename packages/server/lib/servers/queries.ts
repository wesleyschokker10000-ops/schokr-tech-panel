/**
 * Shared tenant-scoped server lookups
 */
import type { HeliaDBClient } from '../../db';
import type { PteroClient } from '../ptero';
import type { PteroServerAttributes } from '../ptero/types';

export interface TenantServerRow {
  id: string;
  tenantId: string;
  name: string;
  pteroServerId: number;
  pteroIdentifier: string;
  eggId: number;
  dockerImage: string;
  memoryMb: number;
  diskMb: number;
  cpuPercent: number;
  locationId: number;
  extraAllocationSlots: number;
  snapshotSlots: number;
  plusLocationSuspended?: number | boolean;
  addonMinecraftVersion?: string | null;
  addonStartupFingerprint?: string | null;
  createdAt: string;
}

/** Columns of the `tenants` table consumed by server resource checks. */
export interface TenantResourceRow {
  packageId: string;
  extraMemoryMb: number;
  extraDiskMb: number;
  extraCpuPercent: number;
  extraServerSlots: number;
}

export async function getTenantServer(
  client: HeliaDBClient,
  tenantId: string,
  serverId: string,
): Promise<TenantServerRow | undefined> {
  const [srv] = await client`
    SELECT id, tenantId, name, pteroServerId, pteroIdentifier, eggId, dockerImage, memoryMb, diskMb, cpuPercent, locationId, extraAllocationSlots, snapshotSlots, plusLocationSuspended, addonMinecraftVersion, addonStartupFingerprint, createdAt
    FROM servers
    WHERE id = ${serverId} AND tenantId = ${tenantId}
    LIMIT 1
  `;
  return srv as TenantServerRow | undefined;
}

export interface ServerFeatureLimits {
  databases: number;
  allocations: number;
  backups: number;
}

export async function resolveAllocationAndLimits(
  ptero: PteroClient,
  srv: { pteroServerId: number; pteroIdentifier: string },
): Promise<{ allocationId: number | null; featureLimits: ServerFeatureLimits | undefined }> {
  let allocationId: number | null = null;
  let featureLimits: ServerFeatureLimits | undefined = undefined;
  try {
    const details = await ptero.getServerDetails(srv.pteroServerId);
    const raw = (details.raw || {}) as {
      attributes?: PteroServerAttributes;
      data?: { attributes?: PteroServerAttributes };
    };
    const attr: Partial<PteroServerAttributes> = raw.attributes || raw.data?.attributes || {};
    if (attr && typeof attr.allocation === 'number') allocationId = attr.allocation;
    const fl: Partial<NonNullable<PteroServerAttributes['feature_limits']>> = attr.feature_limits || {};
    featureLimits = {
      databases: Number(fl.databases ?? 0),
      allocations: Number(fl.allocations ?? 0),
      backups: Number(fl.backups ?? 0),
    };
  } catch {}
  if (!allocationId) {
    try {
      const allocs = await ptero.listServerAllocations(srv.pteroIdentifier);
      const primary = allocs.find((a) => a.isDefault);
      if (primary) allocationId = Number(primary.id);
    } catch {}
  }
  return { allocationId, featureLimits };
}
