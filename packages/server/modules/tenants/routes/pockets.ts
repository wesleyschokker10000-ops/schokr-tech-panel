import { zodErrorResponse } from '../../../lib/schemas';
/**
 * Wallet pockets routes - savings, staking, transfers, interest
 */
import { Hono } from 'hono';
import type { AppEnv } from '../../../lib/hono-env';
import { randomUUID } from 'node:crypto';
import { requireAuth } from '../../../lib/tenants/auth';
import { settlePocketInterest, transferPocket } from '../../../lib/wallet/pockets';
import { operationId, runEconomyOperation, WalletError } from '../../../lib/wallet/service';
import { checkEconomyEligibility } from '../../../lib/economy';
import { createPocketSchema, pocketTransferSchema, updatePocketSchema } from '../../../lib/tenants/schemas';
import type { CountRow, ExistsRow, PocketRow } from '../../../lib/tenants/types';
import { broadcastCreditsUpdated } from '../../../lib/tenants/sse';

const router = new Hono<AppEnv>();

// [GET /:tenantId/wallet/pockets] List all pockets for a tenant
router.get('/:tenantId/wallet/pockets', async (c) => {
  const { client } = c.get('db');
  const sess = await requireAuth(c);
  if (!sess) return c.json({ error: 'Unauthorized' }, 401);
  const tenantId = c.req.param('tenantId');
  const [member] = await client<
    [ExistsRow?]
  >`SELECT 1 FROM tenant_members WHERE tenantId = ${tenantId} AND userId = ${sess.userId} LIMIT 1`;
  if (!member) return c.json({ error: 'Forbidden' }, 403);
  const pockets = await client<PocketRow[]>`
    SELECT id, tenantId, name, color, icon, type, balanceCents, interestRatePerDay, stakingDurationDays, lockedUntil, lastInterestAt, createdAt, updatedAt
    FROM wallet_pockets
    WHERE tenantId = ${tenantId}
    ORDER BY createdAt ASC
  `;
  return c.json({ items: pockets });
});

// [POST /:tenantId/wallet/pockets] Create a new pocket
router.post('/:tenantId/wallet/pockets', async (c) => {
  const { client } = c.get('db');
  const sess = await requireAuth(c);
  if (!sess) return c.json({ error: 'Unauthorized' }, 401);
  const tenantId = c.req.param('tenantId');
  const [member] = await client<
    [ExistsRow?]
  >`SELECT 1 FROM tenant_members WHERE tenantId = ${tenantId} AND userId = ${sess.userId} LIMIT 1`;
  if (!member) return c.json({ error: 'Forbidden' }, 403);

  const eco = await checkEconomyEligibility(c, sess.userId);
  if (!eco.allowed) return c.json({ error: eco.error }, 403);

  const parsed = createPocketSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json(zodErrorResponse(parsed.error), 400);
  const { name, color, icon, type, stakingDurationDays } = parsed.data;

  // Check pocket limit (max 10 pockets per tenant)
  // Calculate interest rate based on type
  let interestRatePerDay = 0;
  if (type === 'savings') {
    interestRatePerDay = 0.001; // 0.1% per day
  } else if (type === 'staking' && stakingDurationDays) {
    if (stakingDurationDays === 7) interestRatePerDay = 0.01; // 1% per day
    else if (stakingDurationDays === 30) interestRatePerDay = 0.02; // 2% per day
    else if (stakingDurationDays === 90) interestRatePerDay = 0.03; // 3% per day
  }

  const id = randomUUID();
  const pocketData: Omit<PocketRow, 'createdAt' | 'updatedAt'> = {
    id,
    tenantId,
    name,
    color,
    icon,
    type,
    balanceCents: 0,
    interestRatePerDay,
    stakingDurationDays: stakingDurationDays || null,
    lockedUntil: null,
    lastInterestAt: null,
  };

  await client.begin(async (handle) => {
    const tx = handle as typeof client;
    await tx`UPDATE tenants SET updatedAt = updatedAt WHERE id = ${tenantId}`;
    const [{ count }] = await tx<[CountRow]>`SELECT COUNT(*) as count FROM wallet_pockets WHERE tenantId = ${tenantId}`;
    if (Number(count) >= 10) throw new WalletError('Maximum 10 pockets allowed');
    await tx`INSERT INTO wallet_pockets ${tx([pocketData])}`;
  });
  const [created] = await client<
    [PocketRow?]
  >`SELECT id, tenantId, name, color, icon, type, balanceCents, interestRatePerDay, stakingDurationDays, lockedUntil, lastInterestAt, createdAt, updatedAt FROM wallet_pockets WHERE id = ${id} LIMIT 1`;
  return c.json(created);
});

// [PATCH /:tenantId/wallet/pockets/:pocketId] Update pocket details (name, color, icon)
router.patch('/:tenantId/wallet/pockets/:pocketId', async (c) => {
  const { client } = c.get('db');
  const sess = await requireAuth(c);
  if (!sess) return c.json({ error: 'Unauthorized' }, 401);
  const tenantId = c.req.param('tenantId');
  const pocketId = c.req.param('pocketId');
  const [member] = await client<
    [ExistsRow?]
  >`SELECT 1 FROM tenant_members WHERE tenantId = ${tenantId} AND userId = ${sess.userId} LIMIT 1`;
  if (!member) return c.json({ error: 'Forbidden' }, 403);
  const parsed = updatePocketSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json(zodErrorResponse(parsed.error), 400);
  const { name, color, icon } = parsed.data;
  const updates: Record<string, string> = { updatedAt: new Date().toISOString() };

  if (name !== undefined) updates.name = name;
  if (color !== undefined) updates.color = color;
  if (icon !== undefined) updates.icon = icon;
  await client`UPDATE wallet_pockets SET ${client(updates)} WHERE id = ${pocketId} AND tenantId = ${tenantId}`;

  const [updated] = await client<
    [PocketRow?]
  >`SELECT id, tenantId, name, color, icon, type, balanceCents, interestRatePerDay, stakingDurationDays, lockedUntil, lastInterestAt, createdAt, updatedAt FROM wallet_pockets WHERE id = ${pocketId} LIMIT 1`;
  if (!updated) return c.json({ error: 'Not found' }, 404);
  return c.json(updated);
});

// [DELETE /:tenantId/wallet/pockets/:pocketId] Delete a pocket (only if empty and not locked)
router.delete('/:tenantId/wallet/pockets/:pocketId', async (c) => {
  const { client } = c.get('db');
  const sess = await requireAuth(c);
  if (!sess) return c.json({ error: 'Unauthorized' }, 401);
  const tenantId = c.req.param('tenantId');
  const pocketId = c.req.param('pocketId');
  const [member] = await client<
    [ExistsRow?]
  >`SELECT 1 FROM tenant_members WHERE tenantId = ${tenantId} AND userId = ${sess.userId} LIMIT 1`;
  if (!member) return c.json({ error: 'Forbidden' }, 403);
  const [pocket] = await client<
    [Pick<PocketRow, 'balanceCents' | 'type' | 'lockedUntil'>?]
  >`SELECT balanceCents, type, lockedUntil FROM wallet_pockets WHERE id = ${pocketId} AND tenantId = ${tenantId} LIMIT 1`;
  if (!pocket) return c.json({ error: 'Not found' }, 404);
  if (Number(pocket.balanceCents) !== 0) return c.json({ error: 'Pocket must be empty before deletion' }, 400);
  // Prevent deleting staking pockets that are locked
  if (pocket.type === 'staking' && pocket.lockedUntil) {
    const now = new Date();
    const lockEnd = new Date(pocket.lockedUntil);
    if (now < lockEnd) {
      const daysRemaining = Math.ceil((lockEnd.getTime() - now.getTime()) / (24 * 60 * 60 * 1000));
      return c.json(
        {
          error: `Cannot delete locked staking pocket. ${daysRemaining} day(s) remaining until ${lockEnd.toISOString().split('T')[0]}`,
        },
        400,
      );
    }
  }
  const removed =
    await client`DELETE FROM wallet_pockets WHERE id = ${pocketId} AND tenantId = ${tenantId} AND balanceCents = 0`;
  if (!Number(removed.count)) throw new WalletError('Pocket must be empty before deletion');
  return c.json({ ok: true });
});

// [POST /:tenantId/wallet/pockets/:pocketId/transfer] Transfer credits to/from a pocket
router.post('/:tenantId/wallet/pockets/:pocketId/transfer', async (c) => {
  const { client } = c.get('db');
  const sess = await requireAuth(c);
  if (!sess) return c.json({ error: 'Unauthorized' }, 401);
  const tenantId = c.req.param('tenantId');
  const pocketId = c.req.param('pocketId');
  const [member] = await client<
    [ExistsRow?]
  >`SELECT 1 FROM tenant_members WHERE tenantId = ${tenantId} AND userId = ${sess.userId} LIMIT 1`;
  if (!member) return c.json({ error: 'Forbidden' }, 403);

  const eco = await checkEconomyEligibility(c, sess.userId);
  if (!eco.allowed) return c.json({ error: eco.error }, 403);

  const parsed = pocketTransferSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json(zodErrorResponse(parsed.error), 400);
  const { amountCents, direction, toPocketId } = parsed.data;

  const id = operationId(`pocket-transfer:${sess.userId}:${tenantId}`, c.req.header('idempotency-key'));
  const result = await runEconomyOperation(client, id, { pocketId, amountCents, direction, toPocketId }, (tx) =>
    transferPocket(tx, tenantId, pocketId, amountCents, direction, toPocketId),
  );
  if ('walletBalanceCents' in result && typeof result.walletBalanceCents === 'number')
    broadcastCreditsUpdated(c, tenantId, result.walletBalanceCents);
  return c.json(result);
});

// [POST /:tenantId/wallet/pockets/distribute-interest] Calculate and distribute interest to all eligible pockets
router.post('/:tenantId/wallet/pockets/distribute-interest', async (c) => {
  const { client } = c.get('db');
  const sess = await requireAuth(c);
  if (!sess) return c.json({ error: 'Unauthorized' }, 401);
  const tenantId = c.req.param('tenantId');
  const [member] = await client<
    [ExistsRow?]
  >`SELECT 1 FROM tenant_members WHERE tenantId = ${tenantId} AND userId = ${sess.userId} LIMIT 1`;
  if (!member) return c.json({ error: 'Forbidden' }, 403);

  const eco = await checkEconomyEligibility(c, sess.userId);
  if (!eco.allowed) return c.json({ error: eco.error }, 403);

  const id = operationId(`pocket-interest:${sess.userId}:${tenantId}`, c.req.header('idempotency-key'));
  const result = await runEconomyOperation(client, id, {}, async (tx) => {
    const pockets = await tx<
      PocketRow[]
    >`SELECT * FROM wallet_pockets WHERE tenantId = ${tenantId} AND type IN ('savings', 'staking') AND balanceCents > 0 AND lastInterestAt IS NOT NULL`;
    let distributed = 0;
    const updates = [];
    for (const pocket of pockets) {
      await tx`UPDATE wallet_pockets SET updatedAt = updatedAt WHERE id = ${pocket.id}`;
      const [current] = await tx<PocketRow[]>`SELECT * FROM wallet_pockets WHERE id = ${pocket.id}`;
      const settled = await settlePocketInterest(tx, current, new Date());
      if (settled) {
        distributed += settled.interest;
        updates.push({
          pocketId: pocket.id,
          pocketName: pocket.name,
          interest: settled.interest,
          days: settled.fullDays,
        });
      }
    }
    return {
      ok: true,
      distributed,
      updates,
      ...(pockets.length === 0 ? { message: 'No eligible pockets for interest' } : {}),
    };
  });
  return c.json(result);
});

export default router;
