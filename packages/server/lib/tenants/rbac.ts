import type { Context } from 'hono';
import type { AppEnv } from '../hono-env';
import type { MemberRow, RoleRow } from './types';

export type TenantPermission =
  | 'dashboard:view'
  | 'dashboard:servers'
  | 'dashboard:activity'
  | 'team:members:view'
  | 'team:members:manage'
  | 'team:settings:view'
  | 'team:settings:manage'
  | 'team:logs:view'
  | 'team:roles:view'
  | 'team:roles:manage'
  | 'servers:view'
  | 'servers:create'
  | 'servers:delete'
  | 'servers:console'
  | 'servers:power'
  | 'servers:files'
  | 'servers:backups'
  | 'servers:snapshots'
  | 'servers:schedules'
  | 'servers:startup'
  | 'servers:network'
  | 'servers:resources'
  | 'servers:settings'
  | 'servers:activity'
  | 'billing:view'
  | 'wallet:view'
  | 'wallet:transfer'
  | 'wallet:manage'
  | 'store:purchase'
  | 'billing:manage'
  | 'store:view'
  | 'rewards:view'
  | 'labs:view'
  | 'labs:manage'
  | 'cohorts:view'
  | 'cohorts:manage'
  | 'cohorts:reset'
  | 'trainer:view'
  | 'audit:export';

export const ALL_PERMISSIONS: TenantPermission[] = [
  'dashboard:view',
  'dashboard:servers',
  'dashboard:activity',
  'team:members:view',
  'team:members:manage',
  'team:settings:view',
  'team:settings:manage',
  'team:logs:view',
  'team:roles:view',
  'team:roles:manage',
  'servers:view',
  'servers:create',
  'servers:delete',
  'servers:console',
  'servers:power',
  'servers:files',
  'servers:backups',
  'servers:snapshots',
  'servers:schedules',
  'servers:startup',
  'servers:network',
  'servers:resources',
  'servers:settings',
  'servers:activity',
  'billing:view',
  'wallet:view',
  'wallet:transfer',
  'wallet:manage',
  'store:purchase',
  'billing:manage',
  'store:view',
  'rewards:view',
  'labs:view',
  'labs:manage',
  'cohorts:view',
  'cohorts:manage',
  'cohorts:reset',
  'trainer:view',
  'audit:export',
];

const DEFAULT_USER_PERMISSIONS: TenantPermission[] = [
  'dashboard:view',
  'dashboard:servers',
  'dashboard:activity',
  'team:members:view',
  'team:settings:view',
  'team:logs:view',
  'team:roles:view',
  'servers:view',
  'servers:console',
  'servers:power',
  'servers:files',
  'servers:backups',
  'servers:snapshots',
  'servers:schedules',
  'servers:startup',
  'servers:network',
  'servers:resources',
  'servers:settings',
  'servers:activity',
  'billing:view',
  'wallet:view',
  'store:view',
  'rewards:view',
];

const ROLE_PREFIX = 'role:';

export interface TenantAccess {
  role: string;
  roleName: string;
  customRoleId: string | null;
  permissions: TenantPermission[];
  serverIds: string[] | '*';
  dashboardSections: string[] | '*';
}

export function parseRoleRef(role: string | null | undefined): string | null {
  const raw = String(role || '');
  if (!raw.startsWith(ROLE_PREFIX)) return null;
  const id = raw.slice(ROLE_PREFIX.length).trim();
  return id || null;
}

function parseJsonArray(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((v) => String(v));
  if (typeof value !== 'string' || !value.trim()) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.map((v) => String(v)) : [];
  } catch {
    return [];
  }
}

function normalizePermissions(input: unknown): TenantPermission[] {
  const set = new Set<TenantPermission>();
  for (const p of parseJsonArray(input)) {
    if ((ALL_PERMISSIONS as string[]).includes(p)) set.add(p as TenantPermission);
  }
  return Array.from(set);
}

function normalizeServerScope(input: unknown): string[] | '*' {
  const ids = parseJsonArray(input).filter(Boolean);
  return ids.includes('*') ? '*' : ids;
}

function normalizeDashboardSections(input: unknown): string[] | '*' {
  const sections = parseJsonArray(input).filter(Boolean);
  return sections.includes('*') ? '*' : sections;
}

export function hasTenantPermission(
  access: TenantAccess | null,
  permission: TenantPermission,
  opts?: { serverId?: string; dashboardSection?: string },
): boolean {
  if (!access) return false;
  if (access.role === 'owner') return true;
  const perms = new Set(access.permissions);
  if (!perms.has(permission)) return false;
  const serverId = opts?.serverId;
  if (serverId && access.serverIds !== '*' && !access.serverIds.includes(serverId)) return false;
  const section = opts?.dashboardSection;
  if (section && access.dashboardSections !== '*' && !access.dashboardSections.includes(section)) return false;
  return true;
}

export async function resolveTenantAccess(
  c: Context<AppEnv>,
  tenantId: string,
  userId: string,
): Promise<TenantAccess | null> {
  return loadTenantAccess(c.get('db').client, tenantId, userId);
}

/** Resolve permissions without an HTTP context, including background work. */
export async function loadTenantAccess(
  client: AppEnv['Variables']['db']['client'],
  tenantId: string,
  userId: string,
): Promise<TenantAccess | null> {
  const [member] = await client<
    [Pick<MemberRow, 'role'>?]
  >`SELECT role FROM tenant_members WHERE tenantId = ${tenantId} AND userId = ${userId} LIMIT 1`;
  if (!member) return null;
  const role = String(member.role || 'user');
  return accessForRole(client, tenantId, role);
}

export async function accessForRole(
  client: AppEnv['Variables']['db']['client'],
  tenantId: string,
  role: string,
): Promise<TenantAccess> {
  if (role === 'owner') {
    return {
      role: 'owner',
      roleName: 'Owner',
      customRoleId: null,
      permissions: ALL_PERMISSIONS,
      serverIds: '*',
      dashboardSections: '*',
    };
  }
  const customRoleId = parseRoleRef(role);
  if (!customRoleId) {
    return {
      role: 'user',
      roleName: 'Member',
      customRoleId: null,
      permissions: DEFAULT_USER_PERMISSIONS,
      serverIds: '*',
      dashboardSections: '*',
    };
  }
  const [customRole] = await client<
    [Pick<RoleRow, 'id' | 'name' | 'permissions' | 'serverIds' | 'dashboardSections'>?]
  >`
    SELECT id, name, permissions, serverIds, dashboardSections
    FROM tenant_roles
    WHERE id = ${customRoleId} AND tenantId = ${tenantId}
    LIMIT 1
  `;
  if (!customRole) {
    return {
      role: 'user',
      roleName: 'Member',
      customRoleId: null,
      permissions: [],
      serverIds: [],
      dashboardSections: [],
    };
  }
  return {
    role,
    roleName: String(customRole.name || 'Custom role'),
    customRoleId,
    permissions: normalizePermissions(customRole.permissions),
    serverIds: normalizeServerScope(customRole.serverIds),
    dashboardSections: normalizeDashboardSections(customRole.dashboardSections),
  };
}

/** A delegated member manager may only grant permissions and scopes they already hold. */
export async function canDelegateRole(
  client: AppEnv['Variables']['db']['client'],
  tenantId: string,
  actor: TenantAccess,
  role: string,
) {
  if (actor.role === 'owner') return true;
  const candidate = await accessForRole(client, tenantId, role);
  const subset = (next: string[] | '*', current: string[] | '*') =>
    current === '*' || (next !== '*' && next.every((value) => current.includes(value)));
  return (
    candidate.role !== 'owner' &&
    candidate.permissions.every((permission) => actor.permissions.includes(permission)) &&
    subset(candidate.serverIds, actor.serverIds) &&
    subset(candidate.dashboardSections, actor.dashboardSections)
  );
}

/** Participant scope for a cohort lab. The per-server scope is applied by the
 * rollout when the lab server exists, so participants never see other servers. */
export const PARTICIPANT_PERMISSIONS: TenantPermission[] = [
  'dashboard:view',
  'dashboard:servers',
  'servers:view',
  'servers:console',
  'servers:power',
  'servers:files',
  'servers:backups',
  'servers:snapshots',
  'servers:schedules',
  'servers:startup',
  'servers:network',
  'servers:resources',
  'servers:settings',
  'servers:activity',
  'wallet:view',
  'labs:view',
  'cohorts:view',
];

export const READ_ONLY_PERMISSIONS: TenantPermission[] = [
  'dashboard:view',
  'dashboard:servers',
  'dashboard:activity',
  'team:members:view',
  'servers:view',
  'servers:activity',
  'labs:view',
  'cohorts:view',
  'trainer:view',
  'audit:export',
];

export interface TenantRolePreset {
  key: 'owner' | 'admin' | 'trainer' | 'participant' | 'assessor';
  name: string;
  description: string;
  permissions: TenantPermission[];
  readOnly: boolean;
}

/** Seeded role presets. Only the non-owner presets become custom roles. */
export const TENANT_ROLE_PRESETS: TenantRolePreset[] = [
  {
    key: 'owner',
    name: 'Eigenaar',
    description: 'Volledige toegang tot de werkruimte.',
    permissions: ALL_PERMISSIONS,
    readOnly: false,
  },
  {
    key: 'admin',
    name: 'Beheerder',
    description: 'Beheert deelnemers, labs en servers, zonder eigenaarsrechten.',
    permissions: ALL_PERMISSIONS.filter((permission) => permission !== 'billing:manage'),
    readOnly: false,
  },
  {
    key: 'trainer',
    name: 'Trainer',
    description: 'Begeleidt cohorten en bekijkt voortgang en servers.',
    permissions: [
      'dashboard:view',
      'dashboard:servers',
      'dashboard:activity',
      'team:members:view',
      'team:logs:view',
      'servers:view',
      'servers:console',
      'servers:power',
      'servers:files',
      'servers:backups',
      'servers:snapshots',
      'servers:schedules',
      'servers:startup',
      'servers:network',
      'servers:resources',
      'servers:settings',
      'servers:activity',
      'wallet:view',
      'labs:view',
      'cohorts:view',
      'trainer:view',
      'audit:export',
    ],
    readOnly: false,
  },
  {
    key: 'participant',
    name: 'Deelnemer',
    description: 'Werkt in het eigen lab binnen een cohort.',
    permissions: PARTICIPANT_PERMISSIONS,
    readOnly: false,
  },
  {
    key: 'assessor',
    name: 'Beoordelaar',
    description: 'Leest voortgang en bewijs, zonder schrijfrechten.',
    permissions: READ_ONLY_PERMISSIONS,
    readOnly: true,
  },
];
