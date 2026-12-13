/**
 * Logout route
 */
import { Hono } from 'hono';
import type { Context } from 'hono';
import type { AppEnv } from '../../../lib/hono-env';
import { extractIp } from '../../../lib/auth/session-helpers';
import { clearSessionCookie, readSessionCookie } from './cookies';

const router = new Hono<AppEnv>();

// [POST /logout] Revokes the current session token
router.post('/', async (c: Context<AppEnv>) => {
  const sessions = c.get('sessions');
  const audit = c.get('audit');
  const auth = c.req.header('authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : readSessionCookie(c) || '';

  if (!token) {
    clearSessionCookie(c);
    return c.json({ ok: true });
  }

  const sess = await sessions.verify(token);
  await sessions.revoke(token);

  if (sess) {
    await audit.log(sess.userId, 'auth:logout', 'user', {
      ip: extractIp(c),
      userAgent: c.req.header('user-agent') || null,
    });
  }

  clearSessionCookie(c);
  return c.json({ ok: true });
});

export default router;
