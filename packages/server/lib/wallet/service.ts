import { requireFeature } from '../features';
import { createHash, randomUUID } from 'node:crypto';
import { assertCents, MAX_BALANCE_CENTS } from '@heliactyl/economy';
import type { HeliaDBClient } from '../../db';

export class WalletError extends Error {
  constructor(
    message: string,
    public readonly status: 400 | 403 | 404 | 409 = 400,
  ) {
    super(message);
  }
}

export interface WalletEntry {
  tenantId: string;
  amountCents: number;
  source: string;
  description: string;
  type?: 'transfer' | 'adjustment' | 'pocket_transfer';
  counterpartyTenantId?: string;
  counterpartyHandle?: string;
  pocketId?: string;
  operationId?: string;
}

/** Write a balance change and its ledger entry on the caller's transaction handle. */
export async function changeWalletBalance(tx: HeliaDBClient, entry: WalletEntry) {
  assertCents(Math.abs(entry.amountCents));
  const changed = await tx`UPDATE tenants SET creditsCents = creditsCents + ${entry.amountCents}
    WHERE id = ${entry.tenantId} AND creditsCents + ${entry.amountCents} >= 0
      AND creditsCents + ${entry.amountCents} <= ${MAX_BALANCE_CENTS}`;
  if (!Number(changed.count)) {
    const [wallet] = await tx`SELECT creditsCents FROM tenants WHERE id = ${entry.tenantId}`;
    if (!wallet) throw new WalletError('Wallet not found', 404);
    throw new WalletError(
      Number(wallet.creditsCents) + entry.amountCents < 0 ? 'Insufficient balance' : 'Wallet limit reached',
    );
  }
  const id = randomUUID();
  await tx`INSERT INTO wallet_transactions ${tx([
    {
      id,
      tenantId: entry.tenantId,
      amountCents: entry.amountCents,
      source: entry.source,
      type: entry.type ?? 'adjustment',
      description: entry.description,
      counterpartyTenantId: entry.counterpartyTenantId ?? null,
      counterpartyHandle: entry.counterpartyHandle ?? null,
      pocketId: entry.pocketId ?? null,
      operationId: entry.operationId ?? null,
      createdAt: new Date().toISOString(),
    },
  ])}`;
  const [row] = await tx`SELECT creditsCents FROM tenants WHERE id = ${entry.tenantId}`;
  const balanceCents = Number(row.creditsCents);
  assertCents(balanceCents);
  return { transactionId: id, balanceCents };
}

/** Derive a durable replay key scoped to the authenticated actor and operation. */
export function operationId(scope: string, key?: string): string {
  if (key !== undefined && (typeof key !== 'string' || !/^[A-Za-z0-9:_-]{1,128}$/.test(key)))
    throw new WalletError('Invalid Idempotency-Key');
  return createHash('sha256')
    .update(JSON.stringify([scope, key ?? randomUUID()]))
    .digest('hex');
}

/** Commit a business operation and its replay result together, including after a lost HTTP response. */
export async function runEconomyOperation<T>(
  client: HeliaDBClient,
  id: string,
  input: unknown,
  execute: (tx: HeliaDBClient) => Promise<T>,
): Promise<T> {
  const fingerprint = createHash('sha256').update(JSON.stringify(input)).digest('hex');
  const replay = (row: { fingerprint: string; result: string }): T => {
    if (row.fingerprint !== fingerprint)
      throw new WalletError('Idempotency-Key was already used for a different request', 409);
    return JSON.parse(row.result) as T;
  };
  try {
    return await client.begin(async (handle) => {
      const tx = handle as HeliaDBClient;
      const [previous] = await tx`SELECT fingerprint, result FROM economy_operations WHERE id = ${id}`;
      if (previous) return replay(previous);
      await tx`INSERT INTO economy_operations ${tx([{ id, fingerprint, result: 'null', createdAt: new Date().toISOString() }])}`;
      const result = await execute(tx);
      await tx`UPDATE economy_operations SET result = ${JSON.stringify(result)} WHERE id = ${id}`;
      return result;
    });
  } catch (error) {
    // A concurrent identical request may have committed while this transaction waited for its unique key.
    const [previous] = await client`SELECT fingerprint, result FROM economy_operations WHERE id = ${id}`;
    if (previous) return replay(previous);
    throw error;
  }
}

/** Transfer both sides and both history entries in one transaction. */
export async function transferWallet(
  tx: HeliaDBClient,
  senderId: string,
  recipientId: string,
  amountCents: number,
  senderLabel: string,
  recipientLabel: string,
  id: string,
) {
  await requireFeature(tx, 'walletTransfers');
  assertCents(amountCents, 1);
  if (senderId === recipientId) throw new WalletError('Cannot transfer to yourself');
  // Consistent lock order avoids deadlocks when two wallets transfer to each other.
  for (const tenantId of [senderId, recipientId].toSorted()) {
    await tx`UPDATE tenants SET updatedAt = updatedAt WHERE id = ${tenantId}`;
  }
  const sender = await changeWalletBalance(tx, {
    tenantId: senderId,
    amountCents: -amountCents,
    source: 'transfer',
    type: 'transfer',
    description: `Transfer to ${recipientLabel.includes('#') ? '' : '@'}${recipientLabel}`,
    counterpartyTenantId: recipientId,
    counterpartyHandle: recipientLabel,
    operationId: id,
  });
  const recipient = await changeWalletBalance(tx, {
    tenantId: recipientId,
    amountCents,
    source: 'transfer',
    type: 'transfer',
    description: `Transfer from ${senderLabel.includes('#') ? '' : '@'}${senderLabel}`,
    counterpartyTenantId: senderId,
    counterpartyHandle: senderLabel,
    operationId: id,
  });
  return { ok: true, balanceCents: sender.balanceCents, recipientBalanceCents: recipient.balanceCents };
}
