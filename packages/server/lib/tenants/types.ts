/**
 * Row shapes for tenant-related tables, derived from schema.yml.
 *
 * Adapter value mapping notes (sqlite):
 * - boolean columns arrive as 0/1 numbers
 * - datetime columns arrive as ISO strings
 * - json columns arrive as serialized strings
 */

/** `tenants` table row */
export interface TenantRow {
  id: string;
  name: string;
  ownerUserId: string;
  packageId: string;
  creditsCents: number;
  /** sqlite boolean: 0 | 1 */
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
}

/** `tenant_members` table row */
export interface MemberRow {
  tenantId: string;
  userId: string;
  role: string;
}

/** `tenant_roles` table row */
export interface RoleRow {
  id: string;
  tenantId: string;
  name: string;
  description: string | null;
  /** json column (serialized string on sqlite) */
  permissions: string;
  /** json column (serialized string on sqlite) */
  serverIds: string | null;
  /** json column (serialized string on sqlite) */
  dashboardSections: string | null;
  createdAt: string;
  updatedAt: string;
}

/** `wallet_pockets` table row */
export interface PocketRow {
  id: string;
  tenantId: string;
  name: string;
  color: string;
  icon: string;
  /** 'regular' | 'savings' | 'staking' */
  type: string;
  balanceCents: number;
  interestRatePerDay: number;
  stakingDurationDays: number | null;
  lockedUntil: string | null;
  lastInterestAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** `wallet_transactions` table row */
export interface WalletTransactionRow {
  id: string;
  tenantId: string;
  /** positive for credit, negative for debit */
  amountCents: number;
  /** 'transfer' | 'adjustment' | 'pocket_transfer' */
  type: string;
  counterpartyTenantId: string | null;
  counterpartyHandle: string | null;
  pocketId: string | null;
  description: string | null;
  createdAt: string;
}

/** `tenant_ptero_accounts` table row */
export interface TenantPteroAccountRow {
  tenantId: string;
  pteroUserId: number;
  email: string;
  encryptedPassword: string;
}

/** `users` table row */
export interface UserRow {
  id: string;
  email: string | null;
  username: string | null;
  passwordHash: string | null;
  discordId: string | null;
  googleId: string | null;
  avatarUrl: string | null;
  /** sqlite boolean: 0 | 1 */
  isAdmin: number;
  /** sqlite boolean: 0 | 1 */
  economyLocked: number;
  economyLockReason: string | null;
  economyLockedAt: string | null;
  maxTenants: number | null;
  referralCode: string | null;
  referredByUserId: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Result row of `SELECT COUNT(*) as count ...` */
export interface CountRow {
  count: number;
}

/** Result row of `SELECT 1 ...` existence probes */
export interface ExistsRow {
  1: number;
}

/** Shape of the value resolved by Bun.SQL for UPDATE/DELETE statements (`count` = affected rows). */
export interface MutationResult {
  count: number;
}
