import { randomUUID } from 'node:crypto';
import { assertCents, interestForDays, MAX_BALANCE_CENTS } from '@heliactyl/economy';
import type { HeliaDBClient } from '../../db';
import type { PocketRow } from '../tenants/types';
import { changeWalletBalance, WalletError } from './service';

async function loadPocket(tx: HeliaDBClient, tenantId: string, id: string) {
  await tx`UPDATE wallet_pockets SET updatedAt = updatedAt WHERE id = ${id} AND tenantId = ${tenantId}`;
  const [pocket] = await tx<PocketRow[]>`SELECT * FROM wallet_pockets WHERE id = ${id} AND tenantId = ${tenantId}`;
  if (!pocket) throw new WalletError('Pocket not found', 404);
  assertCents(Number(pocket.balanceCents));
  return pocket;
}

function requireUnlocked(pocket: PocketRow, now: Date) {
  if (pocket.type === 'staking' && pocket.lockedUntil && new Date(pocket.lockedUntil) > now) {
    throw new WalletError(`Staking is locked until ${new Date(pocket.lockedUntil).toISOString()}`);
  }
}

async function changePocket(
  tx: HeliaDBClient,
  pocket: PocketRow,
  delta: number,
  description: string,
  source = 'pocket_transfer',
) {
  assertCents(Math.abs(delta), 1);
  const changed =
    await tx`UPDATE wallet_pockets SET balanceCents = balanceCents + ${delta}, updatedAt = ${new Date().toISOString()}
    WHERE id = ${pocket.id} AND tenantId = ${pocket.tenantId}
      AND balanceCents + ${delta} >= 0 AND balanceCents + ${delta} <= ${MAX_BALANCE_CENTS}`;
  if (!Number(changed.count)) {
    const [current] = await tx`SELECT balanceCents FROM wallet_pockets WHERE id = ${pocket.id}`;
    throw new WalletError(
      Number(current?.balanceCents) + delta < 0 ? 'Insufficient pocket balance' : 'Pocket limit reached',
    );
  }
  await tx`INSERT INTO wallet_transactions ${tx([
    {
      id: randomUUID(),
      tenantId: pocket.tenantId,
      pocketId: pocket.id,
      amountCents: delta,
      source,
      type: source === 'pocket_interest' ? 'adjustment' : 'pocket_transfer',
      description,
      createdAt: new Date().toISOString(),
    },
  ])}`;
}

/** Settle only complete days against the balance that existed before a deposit or withdrawal. */
export async function settlePocketInterest(tx: HeliaDBClient, pocket: PocketRow, now: Date) {
  if (!pocket.lastInterestAt || !['savings', 'staking'].includes(pocket.type)) return null;
  const previous = new Date(pocket.lastInterestAt).getTime();
  const fullDays = Math.floor((now.getTime() - previous) / 86_400_000);
  if (!Number.isSafeInteger(fullDays) || fullDays < 1) return null;
  const rate = Number(pocket.interestRatePerDay);
  const basisPoints = rate * 10_000;
  if (!Number.isSafeInteger(basisPoints) || basisPoints <= 0 || basisPoints > 300)
    throw new WalletError('Invalid pocket interest configuration');
  const interest = interestForDays(Number(pocket.balanceCents), basisPoints, fullDays);
  if (interest <= 0) return null;
  assertCents(interest, 1);
  const stamp = new Date(previous + fullDays * 86_400_000).toISOString();
  const claim = await tx`UPDATE wallet_pockets SET lastInterestAt = ${stamp}
    WHERE id = ${pocket.id} AND lastInterestAt = ${pocket.lastInterestAt}`;
  if (!Number(claim.count)) return null;
  await changePocket(
    tx,
    pocket,
    interest,
    `Interest earned: ${fullDays} day(s) at ${(rate * 100).toFixed(1)}% per day`,
    'pocket_interest',
  );
  pocket.lastInterestAt = stamp;
  return { interest, fullDays };
}

async function prepareDeposit(tx: HeliaDBClient, pocket: PocketRow, now: Date) {
  await settlePocketInterest(tx, pocket, now);
  let lockedUntil = pocket.lockedUntil;
  if (pocket.type === 'staking' && pocket.stakingDurationDays) {
    const next = new Date(now.getTime() + Number(pocket.stakingDurationDays) * 86_400_000);
    if (!lockedUntil || next > new Date(lockedUntil)) lockedUntil = next.toISOString();
  }
  const lastInterestAt = pocket.type === 'regular' ? null : now.toISOString();
  await tx`UPDATE wallet_pockets SET lockedUntil = ${lockedUntil}, lastInterestAt = ${lastInterestAt} WHERE id = ${pocket.id}`;
}

/** All pocket movements, interest, lock changes, and both ledger entries share one transaction. */
export async function transferPocket(
  tx: HeliaDBClient,
  tenantId: string,
  pocketId: string,
  amountCents: number,
  direction: string,
  toPocketId: string | null,
  now = new Date(),
) {
  assertCents(amountCents, 1);
  if (!['to_pocket', 'from_pocket', 'to_pocket_id'].includes(direction)) throw new WalletError('Invalid direction');
  if (direction === 'to_pocket_id' && pocketId === toPocketId) throw new WalletError('Cannot transfer to same pocket');
  const ids = [pocketId, ...(direction === 'to_pocket_id' && toPocketId ? [toPocketId] : [])].toSorted();
  const pockets = new Map<string, PocketRow>();
  for (const id of ids) {
    try {
      pockets.set(id, await loadPocket(tx, tenantId, id));
    } catch (error) {
      if (id !== pocketId && error instanceof WalletError) throw new WalletError('Destination pocket not found', 404);
      throw error;
    }
  }
  const pocket = pockets.get(pocketId)!;
  if (direction === 'to_pocket') {
    await prepareDeposit(tx, pocket, now);
    await changeWalletBalance(tx, {
      tenantId,
      amountCents: -amountCents,
      source: 'pocket_transfer',
      type: 'pocket_transfer',
      description: `Transfer to pocket "${pocket.name}"`,
    });
    await changePocket(tx, pocket, amountCents, 'Transfer from main wallet');
  } else {
    requireUnlocked(pocket, now);
    await settlePocketInterest(tx, pocket, now);
    if (direction === 'from_pocket') {
      await changePocket(tx, pocket, -amountCents, 'Transfer to main wallet');
      await changeWalletBalance(tx, {
        tenantId,
        amountCents,
        source: 'pocket_transfer',
        type: 'pocket_transfer',
        description: `Transfer from pocket "${pocket.name}"`,
      });
    } else {
      const destination = toPocketId ? pockets.get(toPocketId) : null;
      if (!destination) throw new WalletError('Destination pocket not found', 404);
      await prepareDeposit(tx, destination, now);
      await changePocket(tx, pocket, -amountCents, `Transfer to pocket "${destination.name}"`);
      await changePocket(tx, destination, amountCents, `Transfer from pocket "${pocket.name}"`);
    }
  }
  const [wallet] = await tx`SELECT creditsCents FROM tenants WHERE id = ${tenantId}`;
  const [after] = await tx`SELECT balanceCents FROM wallet_pockets WHERE id = ${pocketId}`;
  if (direction === 'to_pocket_id') {
    const [destination] = await tx`SELECT balanceCents FROM wallet_pockets WHERE id = ${toPocketId}`;
    return {
      ok: true,
      fromPocketBalanceCents: Number(after.balanceCents),
      toPocketBalanceCents: Number(destination.balanceCents),
    };
  }
  return { ok: true, walletBalanceCents: Number(wallet.creditsCents), pocketBalanceCents: Number(after.balanceCents) };
}
