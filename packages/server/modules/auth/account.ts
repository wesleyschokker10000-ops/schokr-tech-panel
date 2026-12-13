import { Hono } from 'hono';
import type { Context } from 'hono';
import type { AppEnv } from '../../lib/hono-env';
import { z } from 'zod';
import { createPasswordService } from '../../lib/password';
import { createRateLimiter } from '../../lib/ratelimit';
import { requireAuth } from '../../lib/auth/auth';
import { registerSchema } from '../../lib/auth/validation';
import { canonicalizeEmail } from '../../lib/auth/email';
import { reserveAccountIdentities } from '../../lib/auth/identities';
import { recentUsernameChanges, validateImageUrl } from '../../lib/users/profile';

const router = new Hono<AppEnv>();

const updateSchema = z.object({
  email: registerSchema.shape.email.optional(),
  username: registerSchema.shape.username.optional(),
  bio: z.string().max(160).nullable().optional(),
  isPrivate: z.boolean().optional(),
  avatarUrl: z.string().nullable().optional(),
  bannerUrl: z.string().nullable().optional(),
});

const passwordSchema = z.object({
  currentPassword: z.string().min(8).max(128),
  newPassword: registerSchema.shape.password,
});

const unlinkSchema = z.object({
  provider: z.enum(['discord', 'google']),
});

const convertSchema = z.object({
  email: registerSchema.shape.email,
  username: registerSchema.shape.username,
  password: registerSchema.shape.password,
});

router.patch('/', async (c: Context<AppEnv>) => {
  const { client } = c.get('db');
  const audit = c.get('audit');
  const sess = await requireAuth(c);
  if (!sess) return c.json({ error: 'Unauthorized' }, 401);

  const body = await c.req.json().catch(() => ({}));
  const parse = updateSchema.safeParse(body);
  if (!parse.success) return c.json({ error: 'Invalid payload' }, 400);
  const { email, username, bio, isPrivate, avatarUrl, bannerUrl } = parse.data;

  const updates: {
    email?: string;
    emailCanonical?: string;
    username?: string;
    bio?: string | null;
    isPrivate?: boolean;
    avatarUrl?: string | null;
    bannerUrl?: string | null;
    usernameChanges?: string;
  } = {};
  if (email) {
    updates.email = email;
    updates.emailCanonical = canonicalizeEmail(email);
  }
  if (username) updates.username = username.trim();
  if (bio !== undefined) updates.bio = bio?.trim() ? bio.trim() : null;
  if (typeof isPrivate === 'boolean') updates.isPrivate = isPrivate;
  if (avatarUrl !== undefined) {
    const imageError = validateImageUrl(avatarUrl, 180_000);
    if (imageError) return c.json({ error: imageError }, 400);
    updates.avatarUrl = avatarUrl;
  }
  if (bannerUrl !== undefined) {
    const imageError = validateImageUrl(bannerUrl, 450_000);
    if (imageError) return c.json({ error: imageError }, 400);
    updates.bannerUrl = bannerUrl;
  }
  if (!Object.keys(updates).length) return c.json({ ok: true });

  if (email) {
    const [e] = (await client`SELECT id FROM users WHERE email = ${email} AND id <> ${sess.userId} LIMIT 1`) as [
      { id: string }?,
    ];
    if (e) return c.json({ error: 'Email already in use' }, 409);
  }
  if (updates.username) {
    const nextUsername = updates.username;
    const [current] = (await client`SELECT username, usernameChanges FROM users WHERE id = ${sess.userId} LIMIT 1`) as [
      { username: string | null; usernameChanges: string | null }?,
    ];
    if (current?.username === nextUsername) {
      delete updates.username;
    } else {
      const recent = recentUsernameChanges(current?.usernameChanges);
      if (recent.length >= 3) {
        return c.json({ error: 'You can only change your username 3 times per month.' }, 429);
      }
      const [taken] =
        (await client`SELECT id FROM users WHERE username = ${nextUsername} AND id <> ${sess.userId} LIMIT 1`) as [
          { id: string }?,
        ];
      if (taken) return c.json({ error: 'Username already in use' }, 409);
      updates.usernameChanges = JSON.stringify([...recent, new Date().toISOString()]);
    }
  }

  await client.begin(async (handle) => {
    const tx = handle as typeof client;
    await reserveAccountIdentities(tx, sess.userId, updates);
    await tx`UPDATE users SET ${tx(updates)} WHERE id = ${sess.userId}`;
  });
  await audit.log(sess.userId, 'account:update', 'user', { metadata: updates });
  return c.json({ ok: true });
});

router.post('/password', async (c: Context<AppEnv>) => {
  const cfg = c.get('config');
  const { client } = c.get('db');
  const audit = c.get('audit');
  const sess = await requireAuth(c);
  if (!sess) return c.json({ error: 'Unauthorized' }, 401);

  const userLimiter = createRateLimiter(c.get('redis'), 'auth:password:user', {
    limit: 5,
    windowSeconds: 900,
    disabled: c.get('config').security?.disableRateLimits,
  });
  const userCheck = await userLimiter(sess.userId);
  if (!userCheck.allowed) {
    return c.json({ error: 'Too many password change attempts. Please wait and try again.' }, 429);
  }

  const body = await c.req.json().catch(() => ({}));
  const parse = passwordSchema.safeParse(body);
  if (!parse.success) return c.json({ error: 'Invalid payload' }, 400);
  const { currentPassword, newPassword } = parse.data;

  const [u] = (await client`SELECT passwordHash FROM users WHERE id = ${sess.userId} LIMIT 1`) as [
    { passwordHash: string | null }?,
  ];
  if (!u?.passwordHash) return c.json({ error: 'Not allowed' }, 400);

  const passwords = createPasswordService(cfg);
  const ok = await passwords.verifyPassword(currentPassword, u.passwordHash);
  if (!ok) return c.json({ error: 'Invalid current password' }, 401);

  const newHash = await passwords.hashPassword(newPassword);
  await client.begin(async (handle) => {
    const tx = handle as typeof client;
    await tx`UPDATE users SET passwordHash = ${newHash} WHERE id = ${sess.userId}`;
    await tx`DELETE FROM user_sessions WHERE userId = ${sess.userId} AND id <> ${sess.id}`;
  });
  await audit.log(sess.userId, 'account:update', 'user', { metadata: { changed: ['password'] } });
  return c.json({ ok: true });
});

// Unlink an OAuth provider from the current account
router.post('/unlink', async (c: Context<AppEnv>) => {
  const { client } = c.get('db');
  const audit = c.get('audit');
  const sess = await requireAuth(c);
  if (!sess) return c.json({ error: 'Unauthorized' }, 401);
  const body = await c.req.json().catch(() => ({}));
  const parse = unlinkSchema.safeParse(body);
  if (!parse.success) return c.json({ error: 'Invalid payload' }, 400);
  const { provider } = parse.data;
  if (provider === 'discord' && c.get('config').oauth?.discord?.enabled === true) {
    return c.json({ error: 'Discord is required for the economy and cannot be unlinked.' }, 400);
  }

  const [u] =
    (await client`SELECT id, passwordHash, discordId, googleId FROM users WHERE id = ${sess.userId} LIMIT 1`) as [
      { id: string; passwordHash: string | null; discordId: string | null; googleId: string | null }?,
    ];
  if (!u) return c.json({ error: 'User not found' }, 404);
  const hasPassword = !!u.passwordHash;
  const providersLinked = [u.discordId, u.googleId].filter(Boolean).length;

  if (!hasPassword && providersLinked <= 1) {
    return c.json({ error: 'Cannot unlink the only authentication method', code: 'needs_conversion' }, 400);
  }
  const field = provider === 'discord' ? 'discordId' : 'googleId';
  await client`UPDATE users SET ${client({ [field]: null })} WHERE id = ${sess.userId}`;
  await audit.log(sess.userId, 'account:update', 'user', { metadata: { unlinked: provider } });
  return c.json({ ok: true });
});

// Convert OAuth-only user into password account (sets password and ensures email/username)
router.post('/convert', async (c: Context<AppEnv>) => {
  const cfg = c.get('config');
  const { client } = c.get('db');
  const audit = c.get('audit');
  const sess = await requireAuth(c);
  if (!sess) return c.json({ error: 'Unauthorized' }, 401);
  const body = await c.req.json().catch(() => ({}));
  const parse = convertSchema.safeParse(body);
  if (!parse.success) return c.json({ error: 'Invalid payload' }, 400);
  const { email, username, password } = parse.data;

  const [u] = (await client`SELECT id, passwordHash FROM users WHERE id = ${sess.userId} LIMIT 1`) as [
    { id: string; passwordHash: string | null }?,
  ];
  if (!u) return c.json({ error: 'User not found' }, 404);
  if (u.passwordHash) return c.json({ error: 'Already has password' }, 400);

  const [e] = (await client`SELECT id FROM users WHERE email = ${email} AND id <> ${sess.userId} LIMIT 1`) as [
    { id: string }?,
  ];
  if (e) return c.json({ error: 'Email already in use' }, 409);
  const [un] = (await client`SELECT id FROM users WHERE username = ${username} AND id <> ${sess.userId} LIMIT 1`) as [
    { id: string }?,
  ];
  if (un) return c.json({ error: 'Username already in use' }, 409);

  const passwords = createPasswordService(cfg);
  const passwordHash = await passwords.hashPassword(password);
  await client.begin(async (handle) => {
    const tx = handle as typeof client;
    await reserveAccountIdentities(tx, sess.userId, { email, username });
    await tx`UPDATE users SET ${tx({ email, emailCanonical: canonicalizeEmail(email), username, passwordHash })} WHERE id = ${sess.userId}`;
  });
  await audit.log(sess.userId, 'account:update', 'user', { metadata: { converted: true } });
  return c.json({ ok: true });
});

// Delete Schokr-Panel account (only if no tenants)
router.delete('/delete', async (c: Context<AppEnv>) => {
  const { client } = c.get('db');
  const sessions = c.get('sessions');
  const sess = await requireAuth(c);
  if (!sess) return c.json({ error: 'Unauthorized' }, 401);
  const [{ count }] = (await client`SELECT COUNT(*) as count FROM tenant_members WHERE userId = ${sess.userId}`) as [
    { count: number | string },
  ];
  if (Number(count) > 0) return c.json({ error: 'Delete tenants first' }, 400);
  await client`DELETE FROM users WHERE id = ${sess.userId}`;
  const auth = c.req.header('authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  await sessions.revoke(token);
  return c.json({ ok: true });
});

export default router;
