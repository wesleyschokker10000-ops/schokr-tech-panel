/**
 * User info compatibility route
 * Compatibility: expose /auth/me mirroring /user/me for existing clients/tests
 */
import { Hono } from 'hono';
import type { Context } from 'hono';
import type { AppEnv } from '../../../lib/hono-env';
import { requireAuth } from '../../../lib/auth/auth';
import { loadProfileUser, mePayload } from '../../../lib/users/profile';

const router = new Hono<AppEnv>();

// [GET /me] Returns current user information
router.get('/', async (c: Context<AppEnv>) => {
  const { client } = c.get('db');
  const sess = await requireAuth(c);
  if (!sess) return c.json({ user: null }, 401);

  const user = await loadProfileUser(client, sess.userId);
  if (!user) return c.json({ user: null }, 404);

  return c.json({ user: mePayload(user) });
});

export default router;
