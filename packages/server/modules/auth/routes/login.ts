/**
 * Login and logout routes
 */
import { Hono } from 'hono';
import { canonicalizeEmail } from '../../../lib/auth/email';
import type { Context } from 'hono';
import type { AppEnv } from '../../../lib/hono-env';
import { createPasswordService } from '../../../lib/password';
import { loginSchema } from '../../../lib/auth/validation';
import { extractSessionMetadata, extractIp } from '../../../lib/auth/session-helpers';
import { createRateLimiter } from '../../../lib/ratelimit';
import { setSessionCookie } from './cookies';
import { zodErrorResponse, verifyCapIfEnabled } from '../helpers';

const router = new Hono<AppEnv>();

/**
 * Row projection from users (schema.yml). Booleans arrive as 0/1 numbers on
 * sqlite; datetimes as ISO strings.
 */
interface LoginUserRow {
  id: string;
  email: string | null;
  username: string | null;
  passwordHash: string | null;
  discordId: string | null;
  isAdmin: number | boolean;
  banned?: number | boolean;
  createdAt: string;
  updatedAt: string;
}

// [POST /login] Authenticates a user with email/username and password
router.post('/', async (c: Context<AppEnv>) => {
  const cfg = c.get('config');
  const { client } = c.get('db');
  const sessions = c.get('sessions');
  const audit = c.get('audit');
  const passwords = createPasswordService(cfg);

  const ipLimiter = createRateLimiter(c.get('redis'), 'auth:login:ip', {
    limit: 10,
    windowSeconds: 60,
    disabled: c.get('config').security?.disableRateLimits,
  });
  const ipCheck = await ipLimiter(extractIp(c) || 'unknown');
  if (!ipCheck.allowed) {
    return c.json({ error: 'Too many login attempts. Please wait and try again.' }, 429);
  }

  const body = await c.req.json().catch(() => ({}));
  const parse = loginSchema.safeParse(body);

  if (!parse.success) {
    return c.json(zodErrorResponse(parse.error), 400);
  }

  const { identifier, password } = parse.data;

  const capError = await verifyCapIfEnabled(c, body);
  if (capError) return capError;

  const canonical = identifier.includes('@') ? canonicalizeEmail(identifier) : null;
  const rows = (await client`
    SELECT id, email, username, passwordHash, discordId, isAdmin, banned, createdAt, updatedAt
    FROM users
    WHERE lower(email) = ${identifier.toLowerCase()} OR emailCanonical = ${canonical} OR lower(username) = ${identifier.toLowerCase()}
    LIMIT 2
  `) as LoginUserRow[];
  const user = rows.length === 1 ? rows[0] : null;

  if (!user || !user.passwordHash) {
    await audit.log(user?.id || '00000000-0000-0000-0000-000000000000', 'auth:fail', 'user', {
      ip: extractIp(c),
      userAgent: c.req.header('user-agent') || null,
      metadata: { reason: 'no_user_or_password' },
    });
    return c.json({ error: 'Invalid credentials' }, 401);
  }

  const ok = await passwords.verifyPassword(password, user.passwordHash);
  if (!ok) {
    await audit.log(user.id, 'auth:fail', 'user', {
      ip: extractIp(c),
      userAgent: c.req.header('user-agent') || null,
      metadata: { reason: 'password_mismatch' },
    });
    return c.json({ error: 'Invalid credentials' }, 401);
  }

  if (user.banned) {
    await audit.log(user.id, 'auth:fail', 'user', {
      ip: extractIp(c),
      userAgent: c.req.header('user-agent') || null,
      metadata: { reason: 'banned' },
    });
    return c.json({ error: 'This account has been suspended.' }, 403);
  }

  const session = await sessions.issue(user.id);

  // Attach IP and User-Agent to the session record
  const { ip, userAgent } = extractSessionMetadata(c);
  await client`UPDATE user_sessions SET ip = ${ip}, userAgent = ${userAgent} WHERE id = ${session.id}`;

  await audit.log(user.id, 'auth:success', 'user', {
    ip: extractIp(c),
    userAgent: c.req.header('user-agent') || null,
  });
  await audit.log(user.id, 'session:issue', 'user', { metadata: { sessionId: session.id } });

  setSessionCookie(c, session.token);
  return c.json({ token: session.token, userId: user.id });
});

export default router;
