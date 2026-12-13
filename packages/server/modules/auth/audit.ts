import { Hono } from 'hono';
import type { Context } from 'hono';
import type { AppEnv } from '../../lib/hono-env';
import { parsePageParams, buildPageMeta } from '../../lib/pagination';
import { requireAuth } from '../../lib/auth/auth';

const router = new Hono<AppEnv>();

router.get('/', async (c: Context<AppEnv>) => {
  const audit = c.get('audit');
  const sess = await requireAuth(c);
  if (!sess) return c.json({ error: 'Unauthorized' }, 401);

  const { page, pageSize } = parsePageParams(new URL(c.req.url).searchParams);
  const result = await audit.listForUser(sess.userId, page, pageSize);
  const items = result.items.map((row) => ({
    id: row.id,
    action: row.action,
    actorType: row.actorType,
    ip: row.ip,
    userAgent: row.userAgent,
    metadata: row.metadata,
    createdAt: row.createdAt,
    tenantId: row.tenantId,
    actorEmail: row.actorEmail,
    actorUsername: row.actorUsername,
  }));
  return c.json({ items, meta: buildPageMeta(items, page, pageSize, result.total) });
});

export default router;
