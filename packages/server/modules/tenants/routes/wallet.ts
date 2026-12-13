import { zodErrorResponse } from '../../../lib/schemas';
/**
 * Tenant wallet routes - balance, transactions, transfers, settings
 */
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../../../lib/hono-env';
import { requireAuth } from '../../../lib/tenants/auth';
import { validateHandle, normalizeHandle } from '../../../lib/tenants/validation';
import { walletTransferSchema } from '../../../lib/tenants/schemas';
import { parsePageParams, buildPageMeta } from '../../../lib/pagination';
import { checkEconomyEligibility } from '../../../lib/economy';
import { broadcastCreditsUpdated } from '../../../lib/tenants/sse';
import { findUserByTag, formatTag, ownerTag, resolveTransferRecipient } from '../../../lib/users/profile';
import type { CountRow, ExistsRow, MemberRow, TenantRow, WalletTransactionRow } from '../../../lib/tenants/types';

import { operationId, runEconomyOperation, transferWallet, WalletError } from '../../../lib/wallet/service';

const router = new Hono<AppEnv>();

// [GET /:tenantId/wallet] Get wallet overview (balance, paymentsEnabled, handle)
router.get('/:tenantId/wallet', async (c) => {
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

  const [row] = await client<
    [Pick<TenantRow, 'creditsCents' | 'paymentsEnabled' | 'handle'>?]
  >`SELECT creditsCents, paymentsEnabled, handle FROM tenants WHERE id = ${tenantId} LIMIT 1`;
  if (!row) return c.json({ error: 'Not found' }, 404);
  return c.json({
    balanceCents: Number(row.creditsCents) || 0,
    paymentsEnabled: !!row.paymentsEnabled,
    handle: row.handle || null,
  });
});

// [GET /:tenantId/wallet/transactions] List wallet transactions (paginated)
router.get('/:tenantId/wallet/transactions', async (c) => {
  const { client } = c.get('db');
  const sess = await requireAuth(c);
  if (!sess) return c.json({ error: 'Unauthorized' }, 401);
  const tenantId = c.req.param('tenantId');
  const [member] = await client<
    [ExistsRow?]
  >`SELECT 1 FROM tenant_members WHERE tenantId = ${tenantId} AND userId = ${sess.userId} LIMIT 1`;
  if (!member) return c.json({ error: 'Forbidden' }, 403);
  const { page, pageSize } = parsePageParams(new URL(c.req.url).searchParams);
  const withUser = (new URL(c.req.url).searchParams.get('with') || '').trim();
  const offset = (page - 1) * pageSize;
  if (withUser) {
    const person = await findUserByTag(client, withUser);
    const label = person
      ? formatTag(person.username, person.discriminator) || person.username
      : withUser.replace(/^@/, '');
    const username = (person?.username || label.split('#')[0] || label).toLowerCase();
    const [owned] = person
      ? await client`SELECT id FROM tenants WHERE ownerUserId = ${person.id} ORDER BY createdAt ASC LIMIT 1`
      : [undefined];
    const partyTenantId = owned?.id || '';
    const [{ count }] = await client<
      [CountRow]
    >`SELECT COUNT(*) as count FROM wallet_transactions WHERE tenantId = ${tenantId} AND (counterpartyHandle = ${label} OR lower(counterpartyHandle) = ${username} OR counterpartyTenantId = ${partyTenantId})`;
    const items = await client<
      Pick<
        WalletTransactionRow,
        | 'id'
        | 'tenantId'
        | 'amountCents'
        | 'type'
        | 'counterpartyTenantId'
        | 'counterpartyHandle'
        | 'description'
        | 'createdAt'
      >[]
    >`
      SELECT id, tenantId, amountCents, type, counterpartyTenantId, counterpartyHandle, description, createdAt
      FROM wallet_transactions
      WHERE tenantId = ${tenantId}
        AND (counterpartyHandle = ${label} OR lower(counterpartyHandle) = ${username} OR counterpartyTenantId = ${partyTenantId})
      ORDER BY createdAt DESC
      LIMIT ${pageSize} OFFSET ${offset}
    `;
    return c.json({ items, meta: buildPageMeta(items, page, pageSize, Number(count)) });
  }
  const [{ count }] = await client<
    [CountRow]
  >`SELECT COUNT(*) as count FROM wallet_transactions WHERE tenantId = ${tenantId}`;
  const items = await client<
    Pick<
      WalletTransactionRow,
      | 'id'
      | 'tenantId'
      | 'amountCents'
      | 'type'
      | 'counterpartyTenantId'
      | 'counterpartyHandle'
      | 'description'
      | 'createdAt'
    >[]
  >`
    SELECT id, tenantId, amountCents, type, counterpartyTenantId, counterpartyHandle, description, createdAt
    FROM wallet_transactions
    WHERE tenantId = ${tenantId}
    ORDER BY createdAt DESC
    LIMIT ${pageSize} OFFSET ${offset}
  `;
  return c.json({ items, meta: buildPageMeta(items, page, pageSize, Number(count)) });
});

// [POST /:tenantId/wallet/transfer] Transfer to another tenant by handle
router.post('/:tenantId/wallet/transfer', async (c) => {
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

  const parsed = walletTransferSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json(zodErrorResponse(parsed.error), 400);
  const { to: toRaw, amountCents } = parsed.data;

  // Sender
  const [sender] = await client<
    [Pick<TenantRow, 'id' | 'creditsCents' | 'paymentsEnabled' | 'handle'>?]
  >`SELECT id, creditsCents, paymentsEnabled, handle FROM tenants WHERE id = ${tenantId} LIMIT 1`;
  if (!sender) return c.json({ error: 'Tenant not found' }, 404);
  if (!sender.paymentsEnabled) return c.json({ error: 'Payments are disabled for this tenant' }, 400);
  const senderLabel = sender.handle || (await ownerTag(client, tenantId));
  if (!senderLabel) return c.json({ error: 'Set a username before transferring' }, 400);
  const resolved = await resolveTransferRecipient(client, toRaw);
  if (!resolved.ok) return c.json({ error: resolved.error }, resolved.status as 400);
  const recipient = { id: resolved.party.tenantId, label: resolved.party.label };
  if (recipient.id === tenantId) return c.json({ error: 'Cannot transfer to yourself' }, 400);

  const id = operationId(`transfer:${sess.userId}:${tenantId}`, c.req.header('idempotency-key'));
  const result = await runEconomyOperation(client, id, { recipientId: recipient.id, amountCents }, async (tx) => {
    const [enabled] = await tx`SELECT paymentsEnabled FROM tenants WHERE id = ${tenantId}`;
    const [accepting] = await tx`SELECT paymentsEnabled FROM tenants WHERE id = ${recipient.id}`;
    if (!enabled?.paymentsEnabled || !accepting?.paymentsEnabled) throw new WalletError('Payments are disabled');
    return transferWallet(tx, tenantId, recipient.id, amountCents, senderLabel, recipient.label, id);
  });
  broadcastCreditsUpdated(c, tenantId, result.balanceCents);
  broadcastCreditsUpdated(c, recipient.id, result.recipientBalanceCents);
  return c.json({ ok: true, balanceCents: result.balanceCents });
});

// [PATCH /:tenantId/wallet/settings] Update wallet settings (paymentsEnabled, handle)
router.patch('/:tenantId/wallet/settings', async (c) => {
  const { client } = c.get('db');
  const sess = await requireAuth(c);
  if (!sess) return c.json({ error: 'Unauthorized' }, 401);
  const tenantId = c.req.param('tenantId');
  const [member] = await client<
    [Pick<MemberRow, 'role'>?]
  >`SELECT role FROM tenant_members WHERE tenantId = ${tenantId} AND userId = ${sess.userId} LIMIT 1`;
  if (!member) return c.json({ error: 'Forbidden' }, 403);

  const parsed = z
    .object({ paymentsEnabled: z.boolean().optional(), handle: z.string().max(64).nullable().optional() })
    .strict()
    .safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json(zodErrorResponse(parsed.error), 400);
  const body = parsed.data;
  const paymentsEnabled = typeof body?.paymentsEnabled === 'boolean' ? Boolean(body.paymentsEnabled) : undefined;
  let handle: string | null | undefined = body?.handle === null ? null : body?.handle;

  if (typeof handle === 'string') {
    handle = normalizeHandle(handle);
    if (handle.length > 0) {
      const validation = validateHandle(handle);
      if (!validation.valid) {
        return c.json({ error: validation.error }, 400);
      }
      const [exists] = await client<
        [Pick<TenantRow, 'id'>?]
      >`SELECT id FROM tenants WHERE handle = ${handle} AND id <> ${tenantId} LIMIT 1`;
      if (exists) return c.json({ error: 'Handle already taken' }, 409);
    }
  }

  // Load current to enforce invariants
  const [current] = await client<
    [Pick<TenantRow, 'paymentsEnabled' | 'handle'>?]
  >`SELECT paymentsEnabled, handle FROM tenants WHERE id = ${tenantId} LIMIT 1`;
  if (!current) return c.json({ error: 'Not found' }, 404);
  const nextHandle = handle === undefined ? current.handle || null : handle;
  const nextEnabled = paymentsEnabled === undefined ? !!current.paymentsEnabled : paymentsEnabled;
  if (nextEnabled && !nextHandle) {
    const tag = await ownerTag(client, tenantId);
    if (!tag) return c.json({ error: 'Set a username before enabling transfers' }, 400);
  }

  await client`UPDATE tenants SET paymentsEnabled = ${nextEnabled}, handle = ${nextHandle || null} WHERE id = ${tenantId}`;
  return c.json({ ok: true, paymentsEnabled: nextEnabled, handle: nextHandle || null });
});

export default router;
