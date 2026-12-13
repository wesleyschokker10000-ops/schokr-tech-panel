import { Hono } from 'hono';
import type { Context } from 'hono';
import type { ModuleManifest } from '../../../types/index';
import type { AppEnv } from '../../lib/hono-env';
import type { ServerModuleContext } from '../../lib/modules';
import { requireAuth } from '../../lib/auth/auth';
import { formatTag, identiconUrl, loadProfileUser, mePayload, parseTag } from '../../lib/users/profile';

const manifest: ModuleManifest = {
  name: 'User',
  author: 'Schokr-Panel',
  targetVersion: '20.11.118',
  description: 'User profile routes',
  dependencies: ['Core'],
};

const router = new Hono<AppEnv>();

router.get('/me', async (c: Context<AppEnv>) => {
  const { client } = c.get('db');
  const sess = await requireAuth(c);
  if (!sess) return c.json({ user: null }, 401);
  const user = await loadProfileUser(client, sess.userId);
  if (!user) return c.json({ user: null }, 404);
  return c.json({ user: mePayload(user, { maxTenants: true }) });
});

router.get('/search', async (c: Context<AppEnv>) => {
  const { client } = c.get('db');
  const sess = await requireAuth(c);
  if (!sess) return c.json({ error: 'Unauthorized' }, 401);
  const q = (c.req.query('q') || '').trim().replace(/^@/, '').toLowerCase();
  const parsed = parseTag(q);
  if (parsed.username.length < 1) return c.json({ items: [] });
  const like = `${parsed.username.slice(0, 32)}%`;
  const rows = (await client`
    SELECT id, username, discriminator, avatarUrl, email
    FROM users
    WHERE lower(username) LIKE ${like} AND isPrivate = 0 AND id <> ${sess.userId}
    ORDER BY username ASC
    LIMIT 6
  `) as {
    id: string;
    username: string | null;
    discriminator: string | null;
    avatarUrl: string | null;
    email: string | null;
  }[];
  return c.json({
    items: rows
      .filter((row) => row.username)
      .map((row) => ({
        userId: row.id,
        username: row.username,
        discriminator: row.discriminator,
        tag: formatTag(row.username, row.discriminator),
        avatarUrl: row.avatarUrl || identiconUrl(row.email),
      })),
  });
});

router.get('/profile', async (c: Context<AppEnv>) => {
  const { client } = c.get('db');
  const sess = await requireAuth(c);
  if (!sess) return c.json({ error: 'Unauthorized' }, 401);
  const parsed = parseTag(c.req.query('tag') || '');
  if (!parsed.username) return c.json({ error: 'User not found' }, 404);
  const username = parsed.username.toLowerCase();
  const [row] = parsed.discriminator
    ? ((await client`
        SELECT id FROM users
        WHERE lower(username) = ${username} AND discriminator = ${parsed.discriminator}
        LIMIT 1
      `) as [{ id: string }?])
    : ((await client`
        SELECT id FROM users WHERE lower(username) = ${username} LIMIT 1
      `) as [{ id: string }?]);
  if (!row) return c.json({ error: 'User not found' }, 404);
  const user = await loadProfileUser(client, row.id);
  if (!user) return c.json({ error: 'User not found' }, 404);
  const isSelf = user.id === sess.userId;
  const [wallet] = (await client`
    SELECT id FROM tenants WHERE ownerUserId = ${user.id} AND paymentsEnabled = 1 LIMIT 1
  `) as [{ id: string }?];
  const hidden = !!user.isPrivate && !isSelf;
  return c.json({
    userId: user.id,
    username: user.username,
    discriminator: user.discriminator,
    tag: formatTag(user.username, user.discriminator),
    avatarUrl: hidden ? null : user.avatarUrl || identiconUrl(user.email),
    bannerUrl: hidden ? null : user.bannerUrl,
    bio: hidden ? null : user.bio,
    isPrivate: !!user.isPrivate,
    isPlus: !hidden && !!user.isPlus,
    isSelf,
    paymentsEnabled: !!wallet,
  });
});

const mod = {
  manifest,
  register: ({ app }: ServerModuleContext) => {
    app.route('/user', router);
  },
};

export default mod;
