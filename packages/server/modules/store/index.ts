import { getTeamPlan } from '../../lib/plus';
import { requireFeature } from '../../lib/features';
import { zodErrorResponse } from '../../lib/schemas';
import { Hono } from 'hono';
import type { Context } from 'hono';
import type { AppEnv } from '../../lib/hono-env';
import type { ModuleManifest, ServerConfig } from '../../../types/index';
import type { ServerModuleContext } from '../../lib/modules';
import { checkEconomyEligibility } from '../../lib/economy';
import { requireTenantPermission } from '../../lib/tenants/auth';
import { changeWalletBalance, operationId, runEconomyOperation } from '../../lib/wallet/service';
import { storePurchaseSchema } from '../../lib/store/schemas';
import { broadcastCreditsUpdated } from '../../lib/tenants/sse';
import { ALLOCATION_SLOT_PRICE_CENTS } from '../../lib/servers/constants';

const router = new Hono<AppEnv>();
router.use('*', async (c, next) => {
  if (c.req.method === 'POST') await requireFeature(c.get('db').client, 'storePurchases');
  await next();
});

interface TenantExtrasRow {
  creditsCents: number;
  extraMemoryMb: number;
  extraDiskMb: number;
  extraCpuPercent: number;
  extraServerSlots: number;
}

export const manifest: ModuleManifest = {
  name: 'Store',
  author: 'Schokr-Panel',
  targetVersion: '20.11.118',
  description: 'Resource store purchases using credits',
};

function getPrices(cfg: ServerConfig, plus = false) {
  const p = cfg.store?.prices || {};
  // Defaults map to:
  // 607.5 credits / 1 GiB RAM, 607.5 credits / 10 GiB disk,
  // 405 credits / 50% CPU, 337.5 credits / server slot.
  const memoryMb = Number(p.memoryMb) || 59.326171875;
  const diskMb = Number(p.diskMb) || 5.9326171875;
  const cpuPercent = Number(p.cpuPercent) || 810;
  const serverSlot = Number(p.serverSlot) || 33750;
  const factor = plus ? 0.8 : 1;
  return {
    memoryMb: memoryMb * factor,
    diskMb: diskMb * factor,
    cpuPercent: cpuPercent * factor,
    serverSlot: serverSlot * factor,
  };
}

async function requireMember(c: Context<AppEnv>, tenantId: string) {
  const result = await requireTenantPermission(c, tenantId, c.req.method === 'GET' ? 'store:view' : 'store:purchase');
  return result ? { userId: result.sess.userId } : null;
}

router.get('/:tenantId/store/prices', async (c) => {
  const cfg = c.get('config');
  const tenantId = c.req.param('tenantId');
  const ok = await requireMember(c, tenantId);
  if (!ok) return c.json({ error: 'Forbidden' }, 403);
  const prices = getPrices(cfg, (await getTeamPlan(c.get('db').client, tenantId)).plus);
  return c.json({ prices });
});

router.get('/:tenantId/store/allocation-slots', async (c) => {
  const tenantId = c.req.param('tenantId');
  if (!(await requireMember(c, tenantId))) return c.json({ error: 'Forbidden' }, 403);
  const { client } = c.get('db');
  const [row] =
    await client`SELECT extraAllocationSlots, availableAllocationSlots FROM tenants WHERE id = ${tenantId} LIMIT 1`;
  if (!row) return c.json({ error: 'Team not found' }, 404);
  const purchased = Number(row.extraAllocationSlots) || 0;
  const available = Number(row.availableAllocationSlots) || 0;
  return c.json({ purchased, assigned: purchased - available, available, priceCents: ALLOCATION_SLOT_PRICE_CENTS });
});

router.post('/:tenantId/store/allocation-slots', async (c) => {
  const { client } = c.get('db');
  const tenantId = c.req.param('tenantId');
  const member = await requireMember(c, tenantId);
  if (!member) return c.json({ error: 'Forbidden' }, 403);
  const [owner] = await client`SELECT 1 FROM tenants WHERE id = ${tenantId} AND ownerUserId = ${member.userId} LIMIT 1`;
  if (!owner) return c.json({ error: 'Only the team owner can buy allocation slots' }, 403);
  const body = await c.req.json().catch(() => ({}));
  if ((await getTeamPlan(client, tenantId)).plus)
    return c.json({ error: 'Plus already includes 10 extra allocations per server. No purchase is needed.' }, 409);
  const quantity = Number(body?.quantity);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 20) {
    return c.json({ error: 'Quantity must be between 1 and 20' }, 400);
  }
  const eco = await checkEconomyEligibility(c, member.userId);
  if (!eco.allowed) return c.json({ error: eco.error }, 403);
  const cost = quantity * ALLOCATION_SLOT_PRICE_CENTS;
  if (body.expectedCostCents !== undefined && body.expectedCostCents !== cost)
    return c.json({ error: 'Store prices changed. Refresh and review your purchase again.' }, 409);
  const id = operationId(`allocation-slots:${member.userId}:${tenantId}`, c.req.header('idempotency-key'));
  const result = await runEconomyOperation(client, id, { quantity }, async (tx) => {
    const charged = await changeWalletBalance(tx, {
      tenantId,
      amountCents: -cost,
      source: 'store_purchase',
      description: `Allocation slots purchase (${quantity})`,
      operationId: id,
    });
    await tx`UPDATE tenants SET extraAllocationSlots = extraAllocationSlots + ${quantity}, availableAllocationSlots = availableAllocationSlots + ${quantity} WHERE id = ${tenantId}`;
    const [after] = await tx`SELECT extraAllocationSlots, availableAllocationSlots FROM tenants WHERE id = ${tenantId}`;
    return {
      ok: true,
      balanceCents: charged.balanceCents,
      purchased: Number(after.extraAllocationSlots),
      available: Number(after.availableAllocationSlots),
    };
  });
  broadcastCreditsUpdated(c, tenantId, result.balanceCents);
  return c.json(result);
});

router.post('/:tenantId/store/purchase', async (c) => {
  const cfg = c.get('config');
  const { client } = c.get('db');
  const audit = c.get('audit');
  const tenantId = c.req.param('tenantId');
  const sess = await requireMember(c, tenantId);
  if (!sess) return c.json({ error: 'Forbidden' }, 403);

  const eco = await checkEconomyEligibility(c, sess.userId);
  if (!eco.allowed) return c.json({ error: eco.error }, 403);

  const parsed = storePurchaseSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json(zodErrorResponse(parsed.error), 400);
  const { memoryMb, diskMb, cpuPercent, serverSlots } = parsed.data;

  const prices = getPrices(cfg, (await getTeamPlan(c.get('db').client, tenantId)).plus);
  const cost = Math.round(
    (memoryMb > 0 ? prices.memoryMb * memoryMb : 0) +
      (diskMb > 0 ? prices.diskMb * diskMb : 0) +
      (cpuPercent > 0 ? prices.cpuPercent * cpuPercent : 0) +
      (serverSlots > 0 ? prices.serverSlot * serverSlots : 0),
  );
  if (cost <= 0) return c.json({ error: 'Invalid cost' }, 400);
  if (parsed.data.expectedCostCents !== undefined && parsed.data.expectedCostCents !== cost)
    return c.json({ error: 'Store prices changed. Refresh and review your purchase again.' }, 409);

  const id = operationId(`store:${sess.userId}:${tenantId}`, c.req.header('idempotency-key'));
  const after = await runEconomyOperation(client, id, { memoryMb, diskMb, cpuPercent, serverSlots }, async (tx) => {
    await changeWalletBalance(tx, {
      tenantId,
      amountCents: -cost,
      source: 'store_purchase',
      description: 'Resources purchase',
      operationId: id,
    });
    await tx`UPDATE tenants SET extraMemoryMb = extraMemoryMb + ${memoryMb}, extraDiskMb = extraDiskMb + ${diskMb},
      extraCpuPercent = extraCpuPercent + ${cpuPercent}, extraServerSlots = extraServerSlots + ${serverSlots} WHERE id = ${tenantId}`;
    const [row] =
      await tx`SELECT creditsCents, extraMemoryMb, extraDiskMb, extraCpuPercent, extraServerSlots FROM tenants WHERE id = ${tenantId}`;
    return row as TenantExtrasRow;
  });

  broadcastCreditsUpdated(c, tenantId, Number(after?.creditsCents) || 0);
  void audit
    .log(sess.userId, 'account:update', 'user', {
      tenantId,
      metadata: { storePurchase: { memoryMb, diskMb, cpuPercent, serverSlots, cost } },
    })
    .catch((error) => console.error('[Store] Audit log failed:', error));

  return c.json({
    ok: true,
    balanceCents: Number(after?.creditsCents) || 0,
    extras: {
      memoryMb: after?.extraMemoryMb,
      diskMb: after?.extraDiskMb,
      cpuPercent: after?.extraCpuPercent,
      serverSlots: after?.extraServerSlots,
    },
  });
});

const mod = {
  manifest,
  register: ({ app }: ServerModuleContext) => {
    app.route('/tenants', router);
  },
};

export default mod;
