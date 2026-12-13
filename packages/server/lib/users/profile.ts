/**
 * Public user identity: username#discriminator, profile fields, and
 * resolving a typed tag to the wallet that should receive a transfer.
 */
import { createHash } from 'node:crypto';
import { canonicalizeEmail } from '../auth/email';
import type { AppEnv } from '../hono-env';

type DbClient = AppEnv['Variables']['db']['client'];

export interface ProfileUserRow {
  isPlus?: boolean;
  id: string;
  email: string | null;
  username: string | null;
  usernameChanges: string | null;
  discriminator: string | null;
  discordId: string | null;
  googleId: string | null;
  avatarUrl: string | null;
  bannerUrl: string | null;
  bio: string | null;
  isPrivate: number | boolean;
  passwordHash: string | null;
  isAdmin: number | boolean;
  maxTenants: number | null;
  createdAt: string;
  updatedAt: string;
}

export function randomDiscriminator(): string {
  const n = Math.floor(Math.random() * 9999) + 1;
  return String(n).padStart(4, '0');
}

/** Same identicon the navbar builds from an email. Email stays on the server. */
export function identiconUrl(email: string | null | undefined, size = 128): string | null {
  const trimmed = email?.trim().toLowerCase();
  if (!trimmed) return null;
  const hash = createHash('sha256').update(trimmed).digest('hex');
  return `https://www.gravatar.com/avatar/${hash}?s=${size}&d=identicon`;
}

const USERNAME_CHANGE_LIMIT = 3;
const USERNAME_CHANGE_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

/** Timestamps of username edits inside the rolling 30-day window. */
export function recentUsernameChanges(raw: unknown, now = Date.now()): string[] {
  let parsed: unknown = raw;
  if (typeof raw === 'string' && raw) {
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = [];
    }
  }
  if (!Array.isArray(parsed)) return [];
  return parsed.filter(
    (value): value is string =>
      typeof value === 'string' && now - new Date(value).getTime() < USERNAME_CHANGE_WINDOW_MS,
  );
}

export function usernameChangesRemaining(raw: unknown, now = Date.now()): number {
  return Math.max(0, USERNAME_CHANGE_LIMIT - recentUsernameChanges(raw, now).length);
}

export function formatTag(username: string | null, discriminator: string | null): string | null {
  if (!username) return null;
  if (!discriminator) return username;
  return `${username}#${discriminator}`;
}

/** Accepts "name", "@name", "name#1234", or "@name#1234". */
export function parseTag(raw: string): { username: string; discriminator: string | null } {
  const trimmed = raw.trim().replace(/^@/, '');
  const hash = trimmed.lastIndexOf('#');
  if (hash > 0) {
    const username = trimmed.slice(0, hash).trim();
    const discriminator = trimmed.slice(hash + 1).trim();
    if (/^\d{4}$/.test(discriminator)) return { username, discriminator };
  }
  return { username: trimmed, discriminator: null };
}

export async function ensureDiscriminator(client: DbClient, userId: string, current: string | null): Promise<string> {
  if (current && /^\d{4}$/.test(current)) return current;
  const tag = randomDiscriminator();
  await client`UPDATE users SET discriminator = ${tag} WHERE id = ${userId}`;
  return tag;
}

export async function loadProfileUser(client: DbClient, userId: string): Promise<ProfileUserRow | null> {
  const [user] = (await client`
    SELECT id, email, username, usernameChanges, discriminator, discordId, googleId, avatarUrl, bannerUrl, bio, isPrivate, passwordHash, isAdmin, maxTenants, createdAt, updatedAt
    FROM users WHERE id = ${userId} LIMIT 1
  `) as [ProfileUserRow?];
  if (!user) return null;
  const [plus] =
    await client`SELECT 1 FROM team_subscriptions s JOIN tenant_members m ON m.tenantId = s.tenantId WHERE m.userId = ${userId} AND s.status IN ('active', 'past_due') AND s.paidUntil > ${new Date().toISOString()} LIMIT 1`;
  user.isPlus = !!plus;
  user.discriminator = await ensureDiscriminator(client, user.id, user.discriminator);
  return user;
}

export function mePayload(user: ProfileUserRow, extras?: { maxTenants?: boolean }) {
  return {
    id: user.id,
    email: user.email,
    username: user.username,
    discriminator: user.discriminator,
    tag: formatTag(user.username, user.discriminator),
    usernameChangesRemaining: usernameChangesRemaining(user.usernameChanges),
    discordId: user.discordId,
    googleId: user.googleId,
    avatarUrl: user.avatarUrl,
    bannerUrl: user.bannerUrl,
    bio: user.bio,
    isPrivate: !!user.isPrivate,
    hasPassword: !!user.passwordHash,
    isAdmin: !!user.isAdmin,
    isPlus: !!user.isPlus,
    ...(extras?.maxTenants
      ? { maxTenants: user.maxTenants === null || user.maxTenants === undefined ? null : Number(user.maxTenants) }
      : {}),
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

const DATA_IMAGE = /^data:image\/(jpeg|png|webp);base64,[a-z0-9+/=\s]+$/i;

export function validateImageUrl(value: string | null, maxLength: number): string | null {
  if (value == null || value === '') return null;
  if (value.length > maxLength) return 'Image is too large';
  if (value.startsWith('https://') || value.startsWith('http://')) return null;
  if (!DATA_IMAGE.test(value)) return 'Use a JPEG, PNG, or WebP image';
  return null;
}

export interface ResolvedParty {
  tenantId: string;
  label: string;
}

export async function findUserByTag(
  client: DbClient,
  raw: string,
): Promise<{
  id: string;
  username: string;
  discriminator: string | null;
} | null> {
  const parsed = parseTag(raw);
  if (!parsed.username) return null;
  const username = parsed.username.toLowerCase();
  const email = raw.trim().includes('@') && !raw.trim().startsWith('@') ? canonicalizeEmail(raw.trim()) : null;
  const users = email
    ? await client`SELECT id, username, discriminator FROM users WHERE emailCanonical = ${email} OR lower(email) = ${raw.trim().toLowerCase()} LIMIT 2`
    : parsed.discriminator
      ? await client`SELECT id, username, discriminator FROM users WHERE lower(username) = ${username} AND discriminator = ${parsed.discriminator} LIMIT 2`
      : await client`SELECT id, username, discriminator FROM users WHERE lower(username) = ${username} LIMIT 2`;
  if (users.length !== 1) return null;
  const user = users[0] as { id: string; username: string; discriminator: string | null };

  if (!user?.username) return null;
  return user;
}

/** Resolve a typed username, tag, or legacy tenant handle to a receiving wallet. */
export async function resolveTransferRecipient(
  client: DbClient,
  raw: string,
): Promise<{ ok: true; party: ResolvedParty } | { ok: false; error: string; status: number }> {
  const parsed = parseTag(raw);
  if (!parsed.username) return { ok: false, error: 'Recipient not found', status: 404 };

  const user = await findUserByTag(client, raw);

  if (user?.username) {
    const [tenant] = (await client`
      SELECT id FROM tenants
      WHERE ownerUserId = ${user.id} AND paymentsEnabled = 1
      ORDER BY createdAt ASC, id ASC
      LIMIT 1
    `) as [{ id: string }?];
    if (!tenant) return { ok: false, error: 'This user is not accepting transfers', status: 400 };
    const discriminator = await ensureDiscriminator(client, user.id, user.discriminator);
    return {
      ok: true,
      party: { tenantId: tenant.id, label: formatTag(user.username, discriminator) || user.username },
    };
  }

  const handle = parsed.username.toLowerCase();
  const [legacy] = (await client`
    SELECT id, handle, paymentsEnabled FROM tenants WHERE handle = ${handle} LIMIT 1
  `) as [{ id: string; handle: string | null; paymentsEnabled: number | boolean }?];
  if (!legacy) return { ok: false, error: 'Recipient not found', status: 404 };
  if (!legacy.paymentsEnabled) return { ok: false, error: 'Recipient cannot receive payments', status: 400 };
  return { ok: true, party: { tenantId: legacy.id, label: legacy.handle || handle } };
}

export async function ownerTag(client: DbClient, tenantId: string): Promise<string | null> {
  const [row] = (await client`
    SELECT u.id, u.username, u.discriminator
    FROM tenants t
    JOIN users u ON u.id = t.ownerUserId
    WHERE t.id = ${tenantId}
    LIMIT 1
  `) as [{ id: string; username: string | null; discriminator: string | null }?];
  if (!row?.username) return null;
  const discriminator = await ensureDiscriminator(client, row.id, row.discriminator);
  return formatTag(row.username, discriminator);
}
