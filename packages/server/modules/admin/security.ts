import { Hono } from 'hono';
import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import type { AppEnv } from '../../lib/hono-env';
import { createPasswordService } from '../../lib/password';
import { createRateLimiter } from '../../lib/ratelimit';
import { createAuditService } from '../../lib/audit';
import { WalletError } from '../../lib/wallet/service';

// The parent router verifies console enrollment and fresh panel authority for writes.
const router = new Hono<AppEnv>();
const reason = z.string().trim().min(8).max(512);
const resetSchema = z
  .object({
    password: z.string().min(8).max(128),
    confirmation: z.string().min(8).max(128),
    currentPassword: z.string().min(1).max(128),
    reason,
  })
  .strict()
  .refine((b) => b.password === b.confirmation, { message: 'Passwords do not match.' });
router.onError((error, c) => {
  if (error instanceof WalletError) return c.json({ error: error.message }, error.status);
  // Never include request bodies, password hashes, or session tokens in logs.
  console.error('[Admin account security] Action failed');
  return c.json({ error: 'Unable to save changes.' }, 502);
});
router.get('/directory/users/:id/security', async (c) => {
  const { client } = c.get('db');
  const id = c.req.param('id');
  const [user] = await client`SELECT id,discordId,googleId,passwordHash FROM users WHERE id=${id}`;
  if (!user) return c.json({ error: 'User not found' }, 404);
  const now = new Date().toISOString();
  const [sessions, notes] = await Promise.all([
    client`SELECT id,createdAt,expiresAt,ip,userAgent FROM user_sessions WHERE userId=${id} AND expiresAt>${now} ORDER BY createdAt DESC LIMIT 100`,
    client`SELECT n.id,n.body,n.createdAt,u.username AS author FROM admin_user_notes n LEFT JOIN users u ON u.id=n.authorUserId WHERE n.targetUserId=${id} ORDER BY n.createdAt DESC,n.id DESC LIMIT 50`,
  ]);
  const [count] = await client`SELECT COUNT(*) AS total FROM user_sessions WHERE userId=${id} AND expiresAt>${now}`;
  return c.json({
    identity: {
      id: user.id,
      discordId: user.discordId,
      hasPassword: !!user.passwordHash,
      googleLinked: !!user.googleId,
    },
    sessions,
    totalSessions: Number(count.total),
    notes,
  });
});
router.post('/directory/users/:id/password', async (c) => {
  const parsed = resetSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success)
    return c.json({ error: 'Enter matching passwords, your current password, and a reason of 8–512 characters.' }, 400);
  const id = c.req.param('id');
  const actor = c.get('adminUserId');
  if (id === actor) return c.json({ error: 'Change your own password in Account settings.' }, 400);
  const limit = createRateLimiter(c.get('redis'), 'admin:password-reset', {
    limit: 5,
    windowSeconds: 900,
    disabled: c.get('config').security?.disableRateLimits,
  });
  if (!(await limit(actor)).allowed)
    return c.json({ error: 'Too many password change attempts. Please wait and try again.' }, 429);
  const { client, adapter } = c.get('db');
  const [admin] = await client`SELECT passwordHash FROM users WHERE id=${actor}`;
  const passwords = createPasswordService(c.get('config'));
  if (
    !admin?.passwordHash ||
    !(await passwords.verifyPassword(parsed.data.currentPassword, String(admin.passwordHash)))
  )
    return c.json({ error: 'Invalid current password' }, 403);
  const newHash = await passwords.hashPassword(parsed.data.password);
  await client.begin(async (handle) => {
    const tx = handle as typeof client;
    const [user] = await tx`SELECT id FROM users WHERE id=${id}`;
    if (!user) throw new WalletError('User not found', 404);
    await tx`UPDATE users SET passwordHash=${newHash},updatedAt=${new Date().toISOString()} WHERE id=${id}`;
    await tx`DELETE FROM user_sessions WHERE userId=${id}`;
    await tx`DELETE FROM afk_sessions WHERE userId=${id}`;
    await createAuditService({ client: tx }, adapter).log(actor, 'account:update', 'user', {
      metadata: { admin: true, operation: 'account.password.reset', targetUserId: id, reason: parsed.data.reason },
    });
  });
  return c.json({ ok: true });
});
router.post('/directory/users/:id/sessions/revoke', async (c) => {
  const parsed = z
    .object({ reason, sessionId: z.string().min(1).max(128).optional() })
    .strict()
    .safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'Provide a reason of 8–512 characters.' }, 400);
  const id = c.req.param('id');
  const actor = c.get('adminUserId');
  if (id === actor) return c.json({ error: 'Manage your own sessions in Account settings.' }, 400);
  const { client, adapter } = c.get('db');
  const revoked = await client.begin(async (handle) => {
    const tx = handle as typeof client;
    const [user] = await tx`SELECT id FROM users WHERE id=${id}`;
    if (!user) throw new WalletError('User not found', 404);
    const selected = parsed.data.sessionId;
    const [count] = selected
      ? await tx`SELECT COUNT(*) AS total FROM user_sessions WHERE userId=${id} AND id=${selected}`
      : await tx`SELECT COUNT(*) AS total FROM user_sessions WHERE userId=${id}`;
    if (selected) await tx`DELETE FROM user_sessions WHERE userId=${id} AND id=${selected}`;
    else {
      await tx`DELETE FROM user_sessions WHERE userId=${id}`;
      await tx`DELETE FROM afk_sessions WHERE userId=${id}`;
    }
    await createAuditService({ client: tx }, adapter).log(actor, 'session:revoke', 'user', {
      metadata: {
        admin: true,
        operation: 'account.sessions.revoke',
        targetUserId: id,
        sessionId: selected ?? null,
        revoked: Number(count.total),
        reason: parsed.data.reason,
      },
    });
    return Number(count.total);
  });
  return c.json({ ok: true, revoked });
});
router.post('/directory/users/:id/notes', async (c) => {
  const parsed = z
    .object({ body: z.string().trim().min(8).max(2000) })
    .strict()
    .safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: 'Write a note of 8–2000 characters.' }, 400);
  const id = c.req.param('id');
  const actor = c.get('adminUserId');
  const { client, adapter } = c.get('db');
  await client.begin(async (handle) => {
    const tx = handle as typeof client;
    const [user] = await tx`SELECT id FROM users WHERE id=${id}`;
    if (!user) throw new WalletError('User not found', 404);
    const noteId = randomUUID();
    await tx`INSERT INTO admin_user_notes (id,targetUserId,authorUserId,body,createdAt) VALUES (${noteId},${id},${actor},${parsed.data.body},${new Date().toISOString()})`;
    await createAuditService({ client: tx }, adapter).log(actor, 'account:update', 'user', {
      metadata: { admin: true, operation: 'account.note.added', targetUserId: id, noteId },
    });
  });
  return c.json({ ok: true }, 201);
});
export default router;
