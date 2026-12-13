import { randomUUID } from 'node:crypto';
import type { HeliaDBClient } from '../../db';
import { PARTICIPANT_PERMISSIONS, parseRoleRef } from '../tenants/rbac';
import type { CohortLabRow, CohortRow } from './types';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function makeJoinCode(length = 8): string {
  let code = '';
  for (let i = 0; i < length; i++) code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  return code;
}

export interface CohortInput {
  name: string;
  labTemplateId: string;
  budgetPocketId?: string | null;
  startsAt?: string | null;
  endsAt?: string | null;
  sessionWindows?: Array<{ days: number[]; start: string; end: string }>;
  autoResetEnabled?: boolean;
  autoResetHourUtc?: number;
  autoDeleteExpired?: boolean;
  maxConcurrentLabs?: number;
}

export interface CohortSummary extends CohortRow {
  participantCount: number;
  labCount: number;
  readyCount: number;
  failedCount: number;
}

export async function listCohorts(client: HeliaDBClient, tenantId: string): Promise<CohortSummary[]> {
  const rows = (await client`
    SELECT c.*,
      (SELECT COUNT(*) FROM cohort_members m WHERE m.cohortId = c.id) AS participantCount,
      (SELECT COUNT(*) FROM cohort_labs l WHERE l.cohortId = c.id) AS labCount,
      (SELECT COUNT(*) FROM cohort_labs l WHERE l.cohortId = c.id AND l.status = 'ready') AS readyCount,
      (SELECT COUNT(*) FROM cohort_labs l WHERE l.cohortId = c.id AND l.status = 'failed') AS failedCount
    FROM cohorts c
    WHERE c.tenantId = ${tenantId}
    ORDER BY c.createdAt DESC
  `) as CohortSummary[];
  return rows;
}

export async function getCohort(
  client: HeliaDBClient,
  tenantId: string,
  cohortId: string,
): Promise<CohortRow | undefined> {
  const [row] = (await client`
    SELECT * FROM cohorts WHERE id = ${cohortId} AND tenantId = ${tenantId} LIMIT 1
  `) as [CohortRow?];
  return row;
}

export async function createCohort(
  client: HeliaDBClient,
  tenantId: string,
  userId: string,
  input: CohortInput,
): Promise<{ ok: true; id: string; joinCode: string } | { ok: false; error: string }> {
  const [template] = (await client`
    SELECT id FROM lab_templates
    WHERE id = ${input.labTemplateId} AND (tenantId = ${tenantId} OR tenantId IS NULL) AND isActive = 1
    LIMIT 1
  `) as [{ id: string }?];
  if (!template) return { ok: false, error: 'Lab template not found' };
  if (input.budgetPocketId) {
    const [pocket] = (await client`
      SELECT id FROM wallet_pockets WHERE id = ${input.budgetPocketId} AND tenantId = ${tenantId} LIMIT 1
    `) as [{ id: string }?];
    if (!pocket) return { ok: false, error: 'Budget pocket not found' };
  }
  const id = randomUUID();
  const now = new Date().toISOString();
  let joinCode = makeJoinCode();
  for (let attempt = 0; attempt < 5; attempt++) {
    const [taken] = (await client`SELECT 1 FROM cohorts WHERE joinCode = ${joinCode} LIMIT 1`) as [
      { '1'?: number }?,
    ];
    if (!taken) break;
    joinCode = makeJoinCode();
  }
  await client`INSERT INTO cohorts ${client([
    {
      id,
      tenantId,
      name: input.name,
      labTemplateId: input.labTemplateId,
      budgetPocketId: input.budgetPocketId ?? null,
      joinCode,
      startsAt: input.startsAt ?? null,
      endsAt: input.endsAt ?? null,
      sessionWindows: JSON.stringify(input.sessionWindows ?? []),
      autoResetEnabled: input.autoResetEnabled ? 1 : 0,
      autoResetHourUtc: input.autoResetHourUtc ?? 3,
      autoDeleteExpired: input.autoDeleteExpired ? 1 : 0,
      maxConcurrentLabs: input.maxConcurrentLabs ?? 50,
      status: 'active',
      createdByUserId: userId,
      createdAt: now,
      updatedAt: now,
    },
  ])}`;
  return { ok: true, id, joinCode };
}

export async function updateCohort(
  client: HeliaDBClient,
  tenantId: string,
  cohortId: string,
  input: Partial<CohortInput> & { status?: string },
): Promise<boolean> {
  const [existing] = (await client`
    SELECT id FROM cohorts WHERE id = ${cohortId} AND tenantId = ${tenantId} LIMIT 1
  `) as [{ id: string }?];
  if (!existing) return false;
  if (input.name !== undefined)
    await client`UPDATE cohorts SET name = ${input.name} WHERE id = ${cohortId} AND tenantId = ${tenantId}`;
  if (input.budgetPocketId !== undefined)
    await client`UPDATE cohorts SET budgetPocketId = ${input.budgetPocketId} WHERE id = ${cohortId} AND tenantId = ${tenantId}`;
  if (input.startsAt !== undefined)
    await client`UPDATE cohorts SET startsAt = ${input.startsAt} WHERE id = ${cohortId} AND tenantId = ${tenantId}`;
  if (input.endsAt !== undefined)
    await client`UPDATE cohorts SET endsAt = ${input.endsAt} WHERE id = ${cohortId} AND tenantId = ${tenantId}`;
  if (input.sessionWindows !== undefined)
    await client`UPDATE cohorts SET sessionWindows = ${JSON.stringify(input.sessionWindows)} WHERE id = ${cohortId} AND tenantId = ${tenantId}`;
  if (input.autoResetEnabled !== undefined)
    await client`UPDATE cohorts SET autoResetEnabled = ${input.autoResetEnabled ? 1 : 0} WHERE id = ${cohortId} AND tenantId = ${tenantId}`;
  if (input.autoResetHourUtc !== undefined)
    await client`UPDATE cohorts SET autoResetHourUtc = ${input.autoResetHourUtc} WHERE id = ${cohortId} AND tenantId = ${tenantId}`;
  if (input.autoDeleteExpired !== undefined)
    await client`UPDATE cohorts SET autoDeleteExpired = ${input.autoDeleteExpired ? 1 : 0} WHERE id = ${cohortId} AND tenantId = ${tenantId}`;
  if (input.maxConcurrentLabs !== undefined)
    await client`UPDATE cohorts SET maxConcurrentLabs = ${input.maxConcurrentLabs} WHERE id = ${cohortId} AND tenantId = ${tenantId}`;
  if (input.status !== undefined)
    await client`UPDATE cohorts SET status = ${input.status} WHERE id = ${cohortId} AND tenantId = ${tenantId}`;
  await client`UPDATE cohorts SET updatedAt = ${new Date().toISOString()} WHERE id = ${cohortId} AND tenantId = ${tenantId}`;
  return true;
}

export async function deleteCohort(
  client: HeliaDBClient,
  tenantId: string,
  cohortId: string,
): Promise<'deleted' | 'not_found' | 'in_use'> {
  const [existing] = (await client`
    SELECT id FROM cohorts WHERE id = ${cohortId} AND tenantId = ${tenantId} LIMIT 1
  `) as [{ id: string }?];
  if (!existing) return 'not_found';
  const [used] = (await client`
    SELECT 1 FROM cohort_labs WHERE cohortId = ${cohortId} AND serverId IS NOT NULL LIMIT 1
  `) as [{ '1'?: number }?];
  if (used) return 'in_use';
  await client`DELETE FROM cohorts WHERE id = ${cohortId} AND tenantId = ${tenantId}`;
  return 'deleted';
}

export async function listCohortMembers(client: HeliaDBClient, cohortId: string) {
  return await client`
    SELECT m.userId, m.role, m.status, m.joinedAt, u.username, u.email, u.avatarUrl
    FROM cohort_members m JOIN users u ON u.id = m.userId
    WHERE m.cohortId = ${cohortId}
    ORDER BY m.createdAt
  `;
}

export async function listCohortLabs(client: HeliaDBClient, cohortId: string): Promise<CohortLabRow[]> {
  return (await client`
    SELECT * FROM cohort_labs WHERE cohortId = ${cohortId} ORDER BY createdAt
  `) as CohortLabRow[];
}

export interface JoinResult {
  ok: boolean;
  status?: number;
  error?: string;
  cohort?: CohortRow;
}

/**
 * Adds the signed-in user to a cohort by join code. The participant role is
 * scoped to the lab server when it is provisioned, so no other server becomes
 * visible through the generic server routes.
 */
export async function joinCohort(
  client: HeliaDBClient,
  joinCode: string,
  userId: string,
): Promise<JoinResult> {
  const [cohort] = (await client`
    SELECT * FROM cohorts WHERE joinCode = ${joinCode} AND status = 'active' LIMIT 1
  `) as [CohortRow?];
  if (!cohort) return { ok: false, status: 404, error: 'Unknown or inactive join code' };

  const [member] = (await client`
    SELECT userId, role FROM tenant_members WHERE tenantId = ${cohort.tenantId} AND userId = ${userId} LIMIT 1
  `) as [{ userId: string; role: string }?];
  if (member) {
    const customRoleId = parseRoleRef(member.role);
    if (member.role === 'owner' || member.role === 'user' || !customRoleId) {
      return {
        ok: false,
        status: 409,
        error: 'You already have broader access to this workspace. Ask an admin to scope your role.',
      };
    }
  }

  const [existing] = (await client`
    SELECT cohortId FROM cohort_members WHERE cohortId = ${cohort.id} AND userId = ${userId} LIMIT 1
  `) as [{ cohortId: string }?];
  if (existing) return { ok: true, cohort };

  const roleId = member ? parseRoleRef(member.role) : await ensureParticipantRole(client, cohort.tenantId, userId);
  if (!member && roleId) {
    await client`INSERT INTO tenant_members ${client([
      { tenantId: cohort.tenantId, userId, role: `role:${roleId}` },
    ])}`;
  }
  await client`INSERT INTO cohort_members ${client([
    {
      cohortId: cohort.id,
      userId,
      role: 'participant',
      status: 'joined',
      invitedByUserId: null,
      joinedAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
    },
  ])}`;
  return { ok: true, cohort };
}

/** Creates a per-participant custom role with no server scope yet. */
export async function ensureParticipantRole(
  client: HeliaDBClient,
  tenantId: string,
  userId: string,
): Promise<string | null> {
  const name = `Deelnemer ${userId.slice(0, 8)}`;
  const [existing] = (await client`
    SELECT id FROM tenant_roles WHERE tenantId = ${tenantId} AND name = ${name} LIMIT 1
  `) as [{ id: string }?];
  if (existing) return String(existing.id);
  const id = randomUUID();
  const now = new Date().toISOString();
  await client`INSERT INTO tenant_roles ${client([
    {
      id,
      tenantId,
      name,
      description: 'Deelnemer van een cohort',
      permissions: JSON.stringify(PARTICIPANT_PERMISSIONS),
      serverIds: JSON.stringify([]),
      dashboardSections: JSON.stringify(['dashboard']),
      createdAt: now,
      updatedAt: now,
    },
  ])}`;
  return id;
}

/** Extends the participant role's server scope with a newly provisioned lab. */
export async function grantParticipantServer(
  client: HeliaDBClient,
  tenantId: string,
  userId: string,
  serverId: string,
) {
  const [member] = (await client`
    SELECT role FROM tenant_members WHERE tenantId = ${tenantId} AND userId = ${userId} LIMIT 1
  `) as [{ role: string }?];
  const roleId = parseRoleRef(member?.role ?? null);
  if (!roleId) return;
  const [role] = (await client`
    SELECT serverIds FROM tenant_roles WHERE id = ${roleId} AND tenantId = ${tenantId} LIMIT 1
  `) as [{ serverIds: string | null }?];
  if (!role) return;
  let ids: string[] = [];
  try {
    const parsed = role.serverIds ? JSON.parse(role.serverIds) : [];
    ids = Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    ids = [];
  }
  if (!ids.includes(serverId)) ids.push(serverId);
  await client`UPDATE tenant_roles SET serverIds = ${JSON.stringify(ids)}, updatedAt = ${new Date().toISOString()} WHERE id = ${roleId} AND tenantId = ${tenantId}`;
}

/** Removes a participant from a cohort. The lab server is kept for auditing. */
export async function removeCohortMember(client: HeliaDBClient, cohortId: string, userId: string) {
  await client`DELETE FROM cohort_members WHERE cohortId = ${cohortId} AND userId = ${userId}`;
}
