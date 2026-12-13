/**
 * Leaderboard routes - global credits rankings
 */
import { Hono } from 'hono';
import type { Context } from 'hono';
import type { AppEnv } from '../../../lib/hono-env';
import { requireAuth } from '../../../lib/auth/auth';
import { formatTag, identiconUrl } from '../../../lib/users/profile';

const router = new Hono<AppEnv>();

interface LeaderboardRow {
  tenantId: string;
  tenantName: string;
  creditsCents: number;
  userId: string | null;
  username: string | null;
  discriminator: string | null;
  avatarUrl: string | null;
  email: string | null;
  isPrivate: number | boolean | null;
}

// [GET /rewards/leaderboard] Get global credits leaderboard
router.get('/rewards/leaderboard', async (c: Context<AppEnv>) => {
  const sess = await requireAuth(c);
  if (!sess) return c.json({ error: 'Unauthorized' }, 401);

  const { client } = c.get('db');
  const items = await client`
    SELECT t.id as tenantId, t.name as tenantName, t.creditsCents,
      u.id as userId, u.username, u.discriminator, u.avatarUrl, u.email, u.isPrivate
    FROM tenants t
    LEFT JOIN users u ON u.id = t.ownerUserId
    ORDER BY t.creditsCents DESC
    LIMIT 10
  `;
  return c.json({
    items: (items as LeaderboardRow[]).map((r) => {
      const tag = formatTag(r.username, r.discriminator);
      return {
        tenantId: r.tenantId,
        tenantName: r.tenantName,
        owner: tag || 'Unknown',
        userId: r.userId,
        username: r.username,
        discriminator: r.discriminator,
        tag,
        avatarUrl: r.isPrivate ? null : r.avatarUrl || identiconUrl(r.email),
        isPrivate: !!r.isPrivate,
        creditsCents: Number(r.creditsCents) || 0,
      };
    }),
  });
});

export default router;
