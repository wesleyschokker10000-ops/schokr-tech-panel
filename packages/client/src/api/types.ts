/**
 * API response DTOs.
 *
 * Shapes mirror exactly what the server routes return (see packages/server/modules/*).
 * Datetimes arrive as ISO strings over JSON; sqlite booleans arrive as 0/1 numbers
 * unless the route explicitly coerces them.
 */

/** Pagination metadata (packages/server/lib/pagination.ts buildPageMeta). */
export interface PageMeta {
  page: number;
  pageSize: number;
  total?: number;
  nextPage?: number | null;
  prevPage?: number | null;
}

export interface Paginated<T> {
  items: T[];
  meta: PageMeta;
}

/** GET api/user/me (packages/server/modules/user/index.ts). */
export interface UserProfile {
  id: string;
  email: string;
  username: string | null;
  discriminator: string | null;
  tag: string | null;
  usernameChangesRemaining?: number;
  discordId: string | null;
  googleId: string | null;
  avatarUrl: string | null;
  bannerUrl: string | null;
  bio: string | null;
  isPrivate: boolean;
  hasPassword?: boolean;
  isAdmin?: boolean;
  isPlus?: boolean;
  maxTenants?: number | null;
  createdAt: string;
  updatedAt: string;
}

/** GET api/user/search item. */
export interface UserSearchHit {
  userId: string;
  username: string | null;
  discriminator: string | null;
  tag: string | null;
  avatarUrl: string | null;
}

/** GET api/user/profile. */
export interface PublicProfile {
  isPlus?: boolean;
  userId: string;
  username: string | null;
  discriminator: string | null;
  tag: string | null;
  avatarUrl: string | null;
  bannerUrl: string | null;
  bio: string | null;
  isPrivate: boolean;
  isSelf: boolean;
  paymentsEnabled: boolean;
}

/**
 * GET api/tenants item: `SELECT t.*, tm.role FROM tenants t JOIN tenant_members tm ...`
 * (packages/server/modules/tenants/routes/core.ts + schema.yml `tenants` columns).
 */
export interface Tenant {
  id: string;
  name: string;
  ownerUserId: string;
  packageId: string;
  creditsCents: number;
  /** sqlite boolean: 0/1 */
  paymentsEnabled: number;
  handle: string | null;
  stripeCustomerId: string | null;
  extraMemoryMb: number;
  extraDiskMb: number;
  extraCpuPercent: number;
  extraServerSlots: number;
  lastDailyRewardClaimISO: string | null;
  currentStreak: number;
  lastStreakUpdateISO: string | null;
  afkLockedByUserId: string | null;
  createdAt: string;
  updatedAt: string;
  /** Membership role of the current user: 'owner' | 'user' | 'role:<id>' */
  role: string;
}

/** GET api/tenants/:tenantId/members item (packages/server/modules/tenants/routes/members.ts). */
export interface TenantMember {
  userId: string;
  /** 'owner' | 'user' | 'role:<id>' */
  role: string;
  email: string | null;
  username: string | null;
  avatarUrl: string | null;
  customRoleId: string | null;
  roleName: string;
}

/**
 * Tenant custom role row (packages/server/modules/tenants/routes/roles.ts).
 * JSON columns arrive as JSON-encoded strings from sqlite.
 */
export interface TenantRole {
  id: string;
  tenantId: string;
  name: string;
  description: string | null;
  permissions: string[] | string;
  serverIds: string[] | string;
  dashboardSections: string[] | string;
  createdAt: string;
  updatedAt: string;
}

/** GET api/tenants/:tenantId/access (packages/server/modules/tenants/routes/roles.ts). */
export interface AccessInfo {
  role: string;
  roleName: string;
  customRoleId: string | null;
  permissions: string[];
  serverIds: string[];
  dashboardSections: string[];
}

/** Audit log entry (packages/server/modules/auth/audit.ts, tenants/routes/audit.ts). */
export interface AuditEntry {
  id: string;
  action: string;
  actorType: string;
  ip: string | null;
  userAgent: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  tenantId: string | null;
  actorEmail: string | null;
  actorUsername: string | null;
}

/** GET api/auth/sessions item (packages/server/modules/auth/sessions.ts). */
export interface SessionEntry {
  id: string;
  createdAt: string;
  expiresAt: string;
  isCurrent: boolean;
  ip: string | null;
  userAgent: string | null;
}

/** Resource limits bundle (packages/server/lib/resources.ts). */
export interface ResourceLimits {
  memoryMb: number;
  diskMb: number;
  cpuPercent: number;
  serverSlots: number;
}

/** Used resources include the live server count. */
export interface ResourceUsage {
  memoryMb: number;
  diskMb: number;
  cpuPercent: number;
  servers: number;
}

/** GET api/tenants/:tenantId/resources (packages/server/modules/tenants/routes/core.ts). */
export interface TenantResources {
  package: ResourceLimits;
  extra: ResourceLimits;
  used: ResourceUsage;
  remaining: ResourceLimits;
}

/** GET api/tenants/:tenantId/wallet/transactions item (packages/server/modules/tenants/routes/wallet.ts). */
export interface WalletTransaction {
  id: string;
  tenantId: string;
  /** positive for credit, negative for debit */
  amountCents: number;
  type: 'transfer' | 'adjustment' | 'pocket_transfer';
  counterpartyTenantId: string | null;
  counterpartyHandle: string | null;
  description: string | null;
  createdAt: string;
}

/** Wallet pocket row (packages/server/modules/tenants/routes/pockets.ts + schema.yml `wallet_pockets`). */
export interface WalletPocket {
  id: string;
  tenantId: string;
  name: string;
  color: string;
  icon: string;
  type: string;
  balanceCents: number;
  interestRatePerDay: number;
  stakingDurationDays: number | null;
  lockedUntil: string | null;
  lastInterestAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** GET api/tenants/:tenantId/billing/purchases item (packages/server/modules/billing/routes/purchases.ts). */
export interface Purchase {
  id: string;
  stripeSessionId: string;
  amountUsdCents: number;
  creditsCents: number;
  status: string;
  createdAt: string;
  completedAt?: string | null;
}

/** GET api/tenants/:tenantId/rewards (packages/server/modules/rewards/routes/daily.ts). */
export interface RewardsStatus {
  daily: {
    canClaim: boolean;
    lastClaimISO?: string | null;
    currentStreak: number;
    nextStreak: number;
    baseRewardCents: number;
    streakBonusCents: number;
    totalRewardCents: number;
  };
  afk: {
    activeCount: number;
    ratePerMinuteCents: number;
    plusMultiplier?: number;
    partyMultiplier: number;
    estimatedPerMinuteCents: number;
  };
}

/** POST api/tenants/:tenantId/rewards/claim response. */
export interface RewardsClaimResult {
  ok: boolean;
  balanceCents: number;
  baseRewardCents: number;
  streakBonusCents: number;
  totalRewardCents: number;
  newStreak: number;
}

/** GET api/rewards/leaderboard item (packages/server/modules/rewards/routes/leaderboard.ts). */
export interface LeaderboardEntry {
  tenantId: string;
  tenantName: string;
  owner: string;
  userId: string | null;
  username: string | null;
  discriminator: string | null;
  tag: string | null;
  avatarUrl: string | null;
  isPrivate: boolean;
  creditsCents: number;
}

/** GET api/tenants/:tenantId/rewards/referral (packages/server/modules/rewards/routes/referral.ts). */
export interface ReferralInfo {
  referralCode: string;
  referralLink: string;
  totalReferred: number;
  totalEarnedCents: number;
}

/**
 * GET api/tenants/:tenantId/rewards/referrals item (packages/server/modules/rewards/routes/referral.ts).
 * NOTE: `referredTenantId` is a nullable column in the DB (FK SET NULL when the referred
 * tenant is deleted); it is kept as `string` here to match the pre-existing client contract.
 */
export interface ReferralEntry {
  id: string;
  referredUserId: string;
  referredTenantId: string;
  referredName: string;
  referredTenantName: string;
  referrerCreditsCents: number;
  referredCreditsCents: number;
  createdAt: string;
}

/** GET api/core/locations item (config-defined; packages/server/modules/core/index.ts). */
export interface LocationInfo {
  id: number;
  slug: string;
  name: string;
  lockedPackage?: string;
  plusOnly?: boolean;
}

/** GET api/core/eggs item (packages/server/modules/core/index.ts). */
export interface EggInfo {
  eggId: number;
  name: string;
  dockerImage: string;
}

/** GET api/core/nodes item (packages/server/lib/ptero PteroNode). */
export interface NodeInfo {
  id: number;
  uuid: string;
  name: string;
  locationId: number;
  fqdn: string;
  scheme: string;
  behindProxy: boolean;
  maintenanceMode: boolean;
  memory: number;
  memoryOverallocate: number;
  disk: number;
  diskOverallocate: number;
  uploadSize: number;
  daemonListen: number;
  daemonSftp: number;
  daemonBase: string;
  createdAt: string;
  updatedAt: string;
}

/** GET api/tenants/:tenantId/servers item (packages/server/modules/servers/index.ts + schema.yml `servers`). */
export interface ServerLastActivity {
  action: string;
  createdAt: string;
  actor: { id: string; email: string | null; username: string | null; avatarUrl: string | null } | null;
}

export interface ServerSummary {
  lastActivity?: ServerLastActivity | null;
  id: string;
  tenantId: string;
  pteroServerId: number;
  pteroIdentifier: string;
  name: string;
  eggId: number;
  dockerImage: string;
  memoryMb: number;
  diskMb: number;
  cpuPercent: number;
  locationId: number;
  createdAt: string;
  /**
   * NOT returned by the server (the short identifier is `pteroIdentifier`).
   * Declared as always-undefined because legacy pages read this key; the value
   * is `undefined` at runtime, exactly as typed.
   */
  identifier?: undefined;
}

/** SFTP details (packages/server/lib/ptero ServerDetails['sftp']). */
export interface SftpDetails {
  host: string;
  port: number;
  username: string;
  url: string;
}

/** Node summary returned with server details (packages/server/lib/ptero ServerDetails['node']). */
export interface ServerNodeInfo {
  id: number | string | null;
  name: string | null;
  fqdn: string | null;
  scheme: string | null;
  public: boolean | null;
}

/** GET api/tenants/:tenantId/servers/:id/details (packages/server/modules/servers/index.ts). */
export interface ServerDetails {
  id: string;
  name: string;
  description: string;
  ip: string | null;
  network: {
    primary: { id: number; host: string; port: number | null; isDefault: boolean } | null;
    count: number;
  };
  node: ServerNodeInfo;
  location: { id: number; slug: string; name: string } | null;
  sftp: SftpDetails;
}

/**
 * GET/PATCH api/tenants/:tenantId/servers/:id/settings (packages/server/modules/servers/routes/settings.ts).
 * `createdAt` is present on GET responses only.
 */
export interface ServerSettings {
  id: string;
  name: string;
  description: string;
  sftp: SftpDetails;
  node: ServerNodeInfo;
  pteroServerId: number;
  identifier: string;
  createdAt?: string;
}

/** File listing entry (packages/server/lib/ptero PteroFileEntry). */
export interface FileEntry {
  name: string;
  mode: string;
  size: number;
  isFile: boolean;
  isSymlink: boolean;
  mime: string | null;
  modifiedAt: string | null;
}

/** Backup DTO (packages/server/modules/servers/routes/backups.ts). */
export interface Backup {
  id: string;
  name: string;
  status: 'completed' | 'processing';
  sizeBytes: number | null;
  checksumSha256: string | null;
  createdAt: string;
  completedAt: string | null;
}

/** Network allocation (packages/server/lib/servers/mappers.ts NetworkAllocationResponse). */
export interface Allocation {
  id: number;
  ip: string;
  ipAlias: string | null;
  port: number;
  notes: string | null;
  isPrimary: boolean;
  displayHost: string;
  displayAddress: string;
}

/** Server activity entry (packages/server/lib/servers/mappers.ts ServerActivityResponse). */
export interface ActivityEntry {
  uuid: string;
  action: string;
  description: string;
  ip: string | null;
  occurredAt: string;
  context: Record<string, unknown> | null;
}

/** Schedule task (packages/server/lib/ptero PteroScheduleTask). */
export interface ScheduleTask {
  id: number;
  sequenceId: number;
  action: string;
  payload: string;
  timeOffset: number;
  isQueued: boolean;
  createdAt: string;
  updatedAt: string;
}

/** Schedule DTO (packages/server/modules/servers/routes/schedules.ts mapSchedule). */
export interface Schedule {
  id: number;
  name: string;
  cron: { minute: string; hour: string; dayOfMonth: string; month: string; dayOfWeek: string };
  isActive: boolean;
  isProcessing: boolean;
  lastRunAt: string | null;
  nextRunAt: string | null;
  createdAt: string;
  updatedAt: string;
  tasks: ScheduleTask[];
}

/** Startup variable (packages/server/lib/servers/mappers.ts StartupVariableResponse). */
export interface StartupVariable {
  key: string;
  name: string;
  description: string;
  value: string;
  defaultValue: string;
  isEditable: boolean;
  rules: string | null;
}

/** GET/PATCH api/tenants/:tenantId/servers/:id/startup (packages/server/lib/servers/mappers.ts buildStartupResponse). */
export interface StartupConfig {
  server: { id: string; name: string | null };
  startup: string;
  dockerImage: string;
  dockerImages?: Record<string, string>;
  environment: Record<string, string>;
  variables: StartupVariable[];
  egg: { id: number | null; name: string | null };
}

export type { AnalyticsResponse, AnalyticsPoint, StatePeriod, AnalyticsState } from '@heliactyl/types/analytics';
