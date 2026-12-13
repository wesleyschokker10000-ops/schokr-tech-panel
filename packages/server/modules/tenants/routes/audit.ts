/**
 * Tenant audit log routes
 */
import { Hono } from 'hono';
import type { AppEnv } from '../../../lib/hono-env';
import { requireTenantPermission } from '../../../lib/tenants/auth';
import { parsePageParams, buildPageMeta } from '../../../lib/pagination';

const router = new Hono<AppEnv>();

// [GET /:tenantId/audit] Lists audit logs for a tenant
router.get('/:tenantId/audit', async (c) => {
  const audit = c.get('audit');
  const tenantId = c.req.param('tenantId');
  const r = await requireTenantPermission(c, tenantId, 'team:logs:view');
  if (!r) return c.json({ error: 'Forbidden' }, 403);

  const { page, pageSize } = parsePageParams(new URL(c.req.url).searchParams);
  const result = await audit.listForTenant(tenantId, page, pageSize);
  const items = result.items.map((item) => ({
    id: item.id,
    action: item.action,
    actorType: item.actorType,
    ip: item.ip,
    userAgent: item.userAgent,
    metadata: item.metadata,
    createdAt: item.createdAt,
    tenantId: item.tenantId,
    actorEmail: item.actorEmail,
    actorUsername: item.actorUsername,
  }));
  return c.json({ items, meta: buildPageMeta(items, page, pageSize, result.total) });
});

export default router;
