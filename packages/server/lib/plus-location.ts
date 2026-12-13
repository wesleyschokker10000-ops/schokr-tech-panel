import type { HeliaDBClient } from '../db';
import type { AuditService } from './audit';
import type { PteroClient } from './ptero';
import { getTeamPlan } from './plus';

export const PLUS_LOCATION_GRACE_DAYS = 7;
export const PLUS_LOCATION_GRACE_MS = PLUS_LOCATION_GRACE_DAYS * 24 * 60 * 60 * 1000;
const SYSTEM_USER_ID = '00000000-0000-0000-0000-000000000000';

export interface PlusLocationServerRow {
  id: string;
  name: string;
  locationId: number;
  pteroServerId: number;
  plusLocationSuspended: number | boolean;
}

export interface PlusLocationGraceState {
  active: boolean;
  graceUntil: string | null;
  expired: boolean;
  servers: PlusLocationServerRow[];
}

export async function plusOnlyLocationIds(client: HeliaDBClient): Promise<Set<number>> {
  const rows = await client`SELECT locationId FROM location_access WHERE plusOnly = TRUE`;
  return new Set(rows.map((row: { locationId: number }) => Number(row.locationId)));
}

export async function plusLocationServers(client: HeliaDBClient, tenantId: string): Promise<PlusLocationServerRow[]> {
  return (await client`
    SELECT s.id, s.name, s.locationId, s.pteroServerId, s.plusLocationSuspended
    FROM servers s
    WHERE s.tenantId = ${tenantId}
      AND s.locationId IN (SELECT locationId FROM location_access WHERE plusOnly = TRUE)
    ORDER BY s.name, s.id
  `) as PlusLocationServerRow[];
}

export function plusLocationGraceUntil(startedAt: string | Date): string {
  return new Date(new Date(startedAt).getTime() + PLUS_LOCATION_GRACE_MS).toISOString();
}

export async function getPlusLocationGrace(client: HeliaDBClient, tenantId: string): Promise<PlusLocationGraceState> {
  const [row] = await client`SELECT startedAt FROM plus_location_grace WHERE tenantId = ${tenantId}`;
  const servers = await plusLocationServers(client, tenantId);
  if (!row?.startedAt) return { active: false, graceUntil: null, expired: false, servers };
  const graceUntil = plusLocationGraceUntil(String(row.startedAt));
  return {
    active: true,
    graceUntil,
    expired: Date.now() >= new Date(graceUntil).getTime(),
    servers,
  };
}

/** Start the one-time grace clock for a team that lost Plus while using locked locations. */
export async function startPlusLocationGrace(
  client: HeliaDBClient,
  tenantId: string,
  startedAt = new Date(),
): Promise<boolean> {
  if ((await getTeamPlan(client, tenantId)).plus) return false;
  if (!(await plusLocationServers(client, tenantId)).length) return false;
  const stamp = startedAt.toISOString();
  await client`INSERT INTO plus_location_grace (tenantId, startedAt, updatedAt) VALUES (${tenantId}, ${stamp}, ${stamp}) ON CONFLICT(tenantId) DO NOTHING`;
  return true;
}

export async function clearPlusLocationGrace(client: HeliaDBClient, tenantId: string): Promise<void> {
  await client`DELETE FROM plus_location_grace WHERE tenantId = ${tenantId}`;
}

async function panelSuspension(ptero: PteroClient, serverId: number): Promise<boolean | null> {
  const getDetails = (ptero as Partial<PteroClient>).getServerDetails;
  if (!getDetails) return null;
  try {
    const details = await getDetails.call(ptero, serverId);
    const raw = details.raw as { attributes?: { suspended?: boolean } } | null | undefined;
    return typeof raw?.attributes?.suspended === 'boolean' ? raw.attributes.suspended : null;
  } catch {
    return null;
  }
}

async function setGraceSuspension(
  client: HeliaDBClient,
  ptero: PteroClient,
  tenantId: string,
  server: PlusLocationServerRow,
  suspended: boolean,
  audit?: AuditService,
): Promise<boolean> {
  const current = await panelSuspension(ptero, server.pteroServerId);
  if (current !== suspended) {
    try {
      await ptero.setServerSuspended(server.pteroServerId, suspended);
    } catch (error) {
      console.warn('[Plus locations] Could not update panel suspension for', server.id, (error as Error).message);
      return false;
    }
  }
  await client`UPDATE servers SET plusLocationSuspended = ${suspended ? 1 : 0} WHERE id = ${server.id}`;
  await audit?.log(SYSTEM_USER_ID, 'account:update', 'system', {
    tenantId,
    metadata: {
      operation: suspended ? 'plus.location.suspend' : 'plus.location.unsuspend',
      serverId: server.id,
      locationId: server.locationId,
    },
  });
  return true;
}

/**
 * Applies the Plus-location policy for one team: no grace while Plus is active,
 * seven days to move or delete after it ends, then panel suspension. Moving out
 * of a locked location (or subscribing again) restores a grace-suspended server.
 */
export async function reconcilePlusLocationAccess(
  client: HeliaDBClient,
  ptero: PteroClient,
  tenantId: string,
  audit?: AuditService,
): Promise<PlusLocationGraceState> {
  const plus = (await getTeamPlan(client, tenantId)).plus;
  const affected = await plusLocationServers(client, tenantId);
  const flagged = (await client`
    SELECT id, name, locationId, pteroServerId, plusLocationSuspended
    FROM servers
    WHERE tenantId = ${tenantId} AND plusLocationSuspended = TRUE
  `) as PlusLocationServerRow[];
  const affectedIds = new Set(affected.map((server) => server.id));

  if (plus || !affected.length) {
    await clearPlusLocationGrace(client, tenantId);
    for (const server of flagged) await setGraceSuspension(client, ptero, tenantId, server, false, audit);
    return { active: false, graceUntil: null, expired: false, servers: affected };
  }

  await startPlusLocationGrace(client, tenantId);
  const state = await getPlusLocationGrace(client, tenantId);

  for (const server of flagged) {
    if (!affectedIds.has(server.id) || !state.expired)
      await setGraceSuspension(client, ptero, tenantId, server, false, audit);
  }
  if (state.expired)
    for (const server of affected) {
      if (!Number(server.plusLocationSuspended)) await setGraceSuspension(client, ptero, tenantId, server, true, audit);
    }
  return getPlusLocationGrace(client, tenantId);
}

export async function reconcileAllPlusLocationAccess(
  client: HeliaDBClient,
  ptero: PteroClient,
  audit?: AuditService,
): Promise<void> {
  const rows = await client`
    SELECT tenantId FROM servers
    WHERE locationId IN (SELECT locationId FROM location_access WHERE plusOnly = TRUE)
    UNION
    SELECT tenantId FROM plus_location_grace
    UNION
    SELECT tenantId FROM servers WHERE plusLocationSuspended = TRUE
  `;
  for (const row of rows as { tenantId: string }[]) {
    try {
      await reconcilePlusLocationAccess(client, ptero, String(row.tenantId), audit);
    } catch (error) {
      console.warn('[Plus locations] Reconcile failed for', row.tenantId, (error as Error).message);
    }
  }
}
