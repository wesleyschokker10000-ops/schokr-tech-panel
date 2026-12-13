import { zodErrorResponse } from '../../../lib/schemas';
import { Hono } from 'hono';
import type { AppEnv } from '../../../lib/hono-env';
import { findTenant } from '../../../lib/management-api/helpers';
import { addOrRemoveCreditsSchema, setCreditsSchema } from '../../../lib/management-api/schemas';
import { changeWalletBalance, operationId, runEconomyOperation, WalletError } from '../../../lib/wallet/service';
import { assertCents } from '@heliactyl/economy';
import { broadcastCreditsUpdated } from '../../../lib/tenants/sse';

const router = new Hono<AppEnv>();
for (const action of ['set', 'add', 'remove'] as const) {
  router.post('/' + action, async (c) => {
    const parsed = (action === 'set' ? setCreditsSchema : addOrRemoveCreditsSchema).safeParse(
      await c.req.json().catch(() => ({})),
    );
    if (!parsed.success) return c.json(zodErrorResponse(parsed.error), 400);
    const { identifier, creditsCents, reason } = parsed.data;
    const { client } = c.get('db');
    const tenant = await findTenant(client, identifier);
    if (!tenant) return c.json({ error: 'Tenant not found' }, 404);
    const id = operationId(`management:${action}:${tenant.id}`, c.req.header('idempotency-key'));
    const result = await runEconomyOperation(client, id, parsed.data, async (tx) => {
      await tx`UPDATE tenants SET updatedAt = updatedAt WHERE id = ${tenant.id}`;
      const [row] = await tx`SELECT creditsCents FROM tenants WHERE id = ${tenant.id}`;
      if (!row) throw new WalletError('Tenant not found', 404);
      const previousBalance = Number(row.creditsCents);
      const delta =
        action === 'set' ? creditsCents - previousBalance : action === 'remove' ? -creditsCents : creditsCents;
      try {
        assertCents(previousBalance + delta);
      } catch {
        throw new WalletError('Insufficient balance or wallet limit reached');
      }
      const changed = await changeWalletBalance(tx, {
        tenantId: String(tenant.id),
        amountCents: delta,
        source: 'management',
        description:
          reason ||
          (action === 'add'
            ? 'Credits added via API'
            : action === 'remove'
              ? 'Credits removed via API'
              : 'Admin adjustment via API'),
        operationId: id,
      });
      return {
        success: true,
        tenantId: String(tenant.id),
        previousBalance,
        newBalance: changed.balanceCents,
        transactionId: changed.transactionId,
        ...(action === 'set'
          ? { difference: delta }
          : action === 'add'
            ? { amountAdded: creditsCents }
            : { amountRemoved: creditsCents }),
      };
    });
    broadcastCreditsUpdated(c, result.tenantId, result.newBalance);
    return c.json(result);
  });
}
export default router;
