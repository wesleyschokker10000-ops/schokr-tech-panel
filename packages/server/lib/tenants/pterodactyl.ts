/**
 * Pterodactyl account management utilities for tenants
 */
import type { Context } from 'hono';
import type { AppEnv } from '../hono-env';
import { randomBytes } from 'node:crypto';
import type { TenantPteroAccountRow, TenantRow, UserRow } from './types';

/**
 * Generate a random password for Pterodactyl accounts
 */
export function generatePassword(length: number = 20): string {
  return randomBytes(Math.ceil(length * 0.75))
    .toString('base64url')
    .slice(0, length);
}

/**
 * Create Pterodactyl user for a tenant
 */
export async function createTenantPteroUser(c: Context<AppEnv>, tenantId: string, ownerUserId: string) {
  const { client } = c.get('db');
  const ptero = c.get('ptero');
  const crypto = c.get('crypto');

  const owner = (
    await client<
      Pick<UserRow, 'email' | 'username'>[]
    >`SELECT email, username FROM users WHERE id = ${ownerUserId} LIMIT 1`
  )[0];
  const email = `${tenantId}.${owner.email}`;
  const username = `tenant_${tenantId.slice(0, 8)}`;
  const first_name = owner.username || 'Owner';
  const last_name = 'Tenant';
  const plain = generatePassword(20);

  const created = await ptero.createUser({ email, username, first_name, last_name, password: plain });
  const encryptedPassword = crypto.encrypt(plain);
  await client`INSERT INTO tenant_ptero_accounts ${client([
    {
      tenantId,
      pteroUserId: created.id,
      email,
      encryptedPassword,
    },
  ])}`;

  return { pteroUserId: created.id, email };
}

/**
 * Ensure tenant has a provisioned Pterodactyl account.
 * If missing, auto-creates one using tenant owner identity.
 */
export async function ensureTenantPteroUser(
  c: Context<AppEnv>,
  tenantId: string,
): Promise<{ pteroUserId: number; email: string }> {
  const { client } = c.get('db');

  const [existing] = await client<[Pick<TenantPteroAccountRow, 'pteroUserId' | 'email'>?]>`
    SELECT pteroUserId, email
    FROM tenant_ptero_accounts
    WHERE tenantId = ${tenantId}
    LIMIT 1
  `;
  if (existing?.pteroUserId) {
    return { pteroUserId: Number(existing.pteroUserId), email: String(existing.email || '') };
  }

  const [tenant] = await client<
    [Pick<TenantRow, 'ownerUserId'>?]
  >`SELECT ownerUserId FROM tenants WHERE id = ${tenantId} LIMIT 1`;
  if (!tenant?.ownerUserId) {
    throw new Error('Tenant owner not found');
  }

  try {
    return await createTenantPteroUser(c, tenantId, String(tenant.ownerUserId));
  } catch (err) {
    // Handle concurrent provisioning race: read the row if another request created it first.
    const [raced] = await client<[Pick<TenantPteroAccountRow, 'pteroUserId' | 'email'>?]>`
      SELECT pteroUserId, email
      FROM tenant_ptero_accounts
      WHERE tenantId = ${tenantId}
      LIMIT 1
    `;
    if (raced?.pteroUserId) {
      return { pteroUserId: Number(raced.pteroUserId), email: String(raced.email || '') };
    }
    throw err;
  }
}

/**
 * Update Pterodactyl user password
 */
export async function updateTenantPassword(c: Context<AppEnv>, tenantId: string, password: string) {
  const { client } = c.get('db');
  const ptero = c.get('ptero');
  const crypto = c.get('crypto');

  const [acct] = await client<
    [Pick<TenantPteroAccountRow, 'pteroUserId'>?]
  >`SELECT pteroUserId FROM tenant_ptero_accounts WHERE tenantId = ${tenantId} LIMIT 1`;
  if (!acct) throw new Error('No tenant account');

  await ptero.updateUser(acct.pteroUserId, { password });
  const encryptedPassword = crypto.encrypt(password);
  await client`UPDATE tenant_ptero_accounts SET encryptedPassword = ${encryptedPassword} WHERE tenantId = ${tenantId}`;
}

/**
 * Rotate Pterodactyl user password
 */
export async function rotateTenantPassword(c: Context<AppEnv>, tenantId: string) {
  const plain = generatePassword(24);
  await updateTenantPassword(c, tenantId, plain);
  return plain;
}

/**
 * Get decrypted Pterodactyl password
 */
export async function getTenantPassword(c: Context<AppEnv>, tenantId: string): Promise<string | null> {
  const { client } = c.get('db');
  const crypto = c.get('crypto');

  const [acct] = await client<
    [Pick<TenantPteroAccountRow, 'encryptedPassword'>?]
  >`SELECT encryptedPassword FROM tenant_ptero_accounts WHERE tenantId = ${tenantId} LIMIT 1`;
  if (!acct || !acct.encryptedPassword) return null;

  try {
    return crypto.decrypt(String(acct.encryptedPassword));
  } catch {
    return null;
  }
}
