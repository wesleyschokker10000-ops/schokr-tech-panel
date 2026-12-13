import { Hono } from 'hono';
import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import Stripe from 'stripe';
import type { Context } from 'hono';
import type { AppEnv } from '../../lib/hono-env';
import type { HeliaDBClient } from '../../db';
import type { PurchaseRow } from '../../lib/billing/types';
import { createAuditService } from '../../lib/audit';
import { WalletError, changeWalletBalance, runEconomyOperation } from '../../lib/wallet/service';
import { featureNames } from '../../lib/features';
import { getTeamPackage } from '../../lib/plus';
import { finalizePendingReferral } from '../../lib/auth/registration';
import { verifyRecoverablePurchase } from '../../lib/billing/recovery';
import { applyCreditsToTenant } from '../../lib/billing/transactions';
import {
  broadcastCreditsUpdated,
  broadcastMemberAdded,
  broadcastMemberRemoved,
  broadcastMemberRoleUpdated,
} from '../../lib/tenants/sse';

const router = new Hono<AppEnv>();
const reasonSchema = z.string().trim().min(8).max(512);
function paging(c: Context<AppEnv>) {
  const page = Math.max(1, Math.min(10000, Math.trunc(Number(c.req.query('page')) || 1)));
  return { page, offset: (page - 1) * 25, q: `%${(c.req.query('q') || '').trim().slice(0, 100).toLowerCase()}%` };
}
async function body<S extends z.ZodType>(c: Context<AppEnv>, schema: S): Promise<z.infer<S>> {
  const p = schema.safeParse(await c.req.json().catch(() => null));
  if (!p.success) throw new WalletError('Enter valid values and a reason of 8–512 characters.');
  return p.data;
}
function log(
  c: Context<AppEnv>,
  tx: HeliaDBClient,
  operation: string,
  metadata: Record<string, unknown>,
  tenantId?: string,
) {
  return createAuditService({ client: tx }, c.get('db').adapter).log(c.get('adminUserId'), 'account:update', 'user', {
    tenantId,
    metadata: { admin: true, operation, ...metadata },
  });
}
router.onError((e, c) => {
  if (e instanceof WalletError) return c.json({ error: e.message }, e.status);
  console.error('[Admin operations]', e);
  return c.json({ error: 'Unable to complete this action. Refresh before retrying.' }, 502);
});

router.get('/wallet/history', async (c) => {
  const { client } = c.get('db');
  const { page, offset, q } = paging(c);
  const tenant = c.req.query('team') || '';
  const source = c.req.query('source') || '';
  const [items, [count], sources] = await Promise.all([
    client`SELECT w.*,t.name AS teamName,u.username AS owner,u.id AS ownerId,r.operationId AS reversedBy FROM wallet_transactions w JOIN tenants t ON t.id=w.tenantId JOIN users u ON u.id=t.ownerUserId LEFT JOIN wallet_reversals r ON r.originalId=w.id WHERE (LOWER(t.name) LIKE ${q} OR LOWER(COALESCE(u.username,'')) LIKE ${q} OR w.id LIKE ${q}) AND (${tenant}='' OR w.tenantId=${tenant}) AND (${source}='' OR w.source=${source}) ORDER BY w.createdAt DESC,w.id LIMIT 25 OFFSET ${offset}`,
    client`SELECT COUNT(*) AS total FROM wallet_transactions w JOIN tenants t ON t.id=w.tenantId JOIN users u ON u.id=t.ownerUserId WHERE (LOWER(t.name) LIKE ${q} OR LOWER(COALESCE(u.username,'')) LIKE ${q} OR w.id LIKE ${q}) AND (${tenant}='' OR w.tenantId=${tenant}) AND (${source}='' OR w.source=${source})`,
    client`SELECT DISTINCT source FROM wallet_transactions ORDER BY source LIMIT 100`,
  ]);
  return c.json({ items, total: Number(count.total), page, sources: sources.map((s: { source: string }) => s.source) });
});
router.post('/wallet/history/:id/reverse', async (c) => {
  const { reason } = await body(c, z.object({ reason: reasonSchema }).strict());
  const { client } = c.get('db');
  const id = c.req.param('id');
  // The original transaction supplies the replay key: even different browser retries reverse it only once.
  const result = await runEconomyOperation(client, `admin:reverse:${id}`, { id }, async (tx) => {
    const [entry] = await tx`SELECT * FROM wallet_transactions WHERE id=${id}`;
    if (!entry) throw new WalletError('Transaction not found', 404);
    if (
      entry.pocketId ||
      entry.type === 'pocket_transfer' ||
      String(entry.source).startsWith('pocket_') ||
      ['admin_reversal', 'transfer_reversal'].includes(String(entry.source))
    )
      throw new WalletError('Pocket movements and reversal entries require a targeted adjustment.');
    if (
      entry.type === 'transfer' &&
      entry.source !== 'transfer' &&
      (entry.counterpartyTenantId || entry.source === 'unknown')
    )
      throw new WalletError('This legacy transfer cannot be safely reversed automatically.');
    const entries =
      entry.source === 'transfer' && entry.operationId
        ? await tx`SELECT * FROM wallet_transactions WHERE operationId=${entry.operationId} AND source='transfer'`
        : [entry];
    if (
      entry.source === 'transfer' &&
      (!entry.operationId ||
        entries.length !== 2 ||
        entries.reduce((n: number, r: { amountCents: number }) => n + Number(r.amountCents), 0) !== 0 ||
        entries[0].tenantId === entries[1].tenantId)
    )
      throw new WalletError('This legacy transfer cannot be safely reversed automatically.');
    for (const item of entries.toSorted((a: { tenantId: string }, b: { tenantId: string }) =>
      String(a.tenantId).localeCompare(String(b.tenantId)),
    ))
      await tx`UPDATE tenants SET updatedAt=updatedAt WHERE id=${item.tenantId}`;
    const balances: Array<{ tenantId: string; balanceCents: number }> = [];
    for (const item of entries) {
      const [prior] = await tx`SELECT originalId FROM wallet_reversals WHERE originalId=${item.id}`;
      if (prior) throw new WalletError('Transaction already reversed', 409);
      await tx`INSERT INTO wallet_reversals ${tx([{ originalId: item.id, operationId: `admin:reverse:${id}`, actorId: c.get('adminUserId'), reason }])}`;
      const changed = await changeWalletBalance(tx, {
        tenantId: String(item.tenantId),
        amountCents: -Number(item.amountCents),
        source: entry.source === 'transfer' ? 'transfer_reversal' : 'admin_reversal',
        description: reason,
        operationId: `admin:reverse:${id}`,
      });
      balances.push({ tenantId: String(item.tenantId), balanceCents: changed.balanceCents });
    }
    await log(
      c,
      tx,
      'wallet.reversal',
      { originalId: id, transactionIds: entries.map((e: { id: string }) => e.id), reason },
      String(entry.tenantId),
    );
    return { ok: true, balances };
  });
  for (const b of result.balances) {
    const [wallet] = await client`SELECT creditsCents FROM tenants WHERE id=${b.tenantId}`;
    if (wallet) broadcastCreditsUpdated(c, b.tenantId, Number(wallet.creditsCents));
  }
  return c.json(result);
});
router.get('/referrals', async (c) => {
  const { client } = c.get('db');
  const { page, offset, q } = paging(c);
  const filter = c.req.query('state') || 'all';
  const state = client`CASE WHEN r.id IS NOT NULL THEN 'paid' WHEN v.decision IS NOT NULL THEN v.decision ELSE 'pending' END`;
  const where = client`u.referredByUserId IS NOT NULL AND (LOWER(COALESCE(u.username,'')) LIKE ${q} OR LOWER(COALESCE(p.username,'')) LIKE ${q} OR LOWER(u.email) LIKE ${q}) AND (${filter}='all' OR ${state}=${filter})`;
  const [items, [count]] = await Promise.all([
    client`SELECT u.id,u.username,u.email,u.createdAt,u.discordId,u.banned,u.economyLocked,p.id AS referrerId,p.username AS referrer,p.discordId AS referrerDiscordId,${state} AS state,r.referrerCreditsCents,r.referredCreditsCents,v.reason AS reviewReason,
 (SELECT COUNT(*) FROM users siblings WHERE siblings.referredByUserId=p.id) AS chainSize,
 (SELECT COUNT(DISTINCT other.userId) FROM audit_logs own JOIN audit_logs other ON other.ip=own.ip AND other.action='auth:register' WHERE own.userId=u.id AND own.action='auth:register' AND own.ip IS NOT NULL AND own.ip<>'' AND other.userId<>u.id) AS sharedSignupIpAccounts
 FROM users u JOIN users p ON p.id=u.referredByUserId LEFT JOIN referrals r ON r.referredUserId=u.id LEFT JOIN referral_reviews v ON v.userId=u.id WHERE ${where} ORDER BY u.createdAt DESC,u.id LIMIT 25 OFFSET ${offset}`,
    client`SELECT COUNT(*) AS total FROM users u JOIN users p ON p.id=u.referredByUserId LEFT JOIN referrals r ON r.referredUserId=u.id LEFT JOIN referral_reviews v ON v.userId=u.id WHERE ${where}`,
  ]);
  return c.json({ items, total: Number(count.total), page });
});
router.post('/referrals/:id/review', async (c) => {
  const input = await body(c, z.object({ decision: z.enum(['approved', 'rejected']), reason: reasonSchema }).strict());
  const { client } = c.get('db');
  const userId = c.req.param('id');
  await client.begin(async (handle) => {
    const tx = handle as HeliaDBClient;
    await tx`UPDATE users SET updatedAt=updatedAt WHERE id=${userId}`;
    const [user] = await tx`SELECT referredByUserId FROM users WHERE id=${userId}`;
    if (!user?.referredByUserId) throw new WalletError('Referral not found', 404);
    const [paid] = await tx`SELECT id FROM referrals WHERE referredUserId=${userId}`;
    if (paid) throw new WalletError('Reward already paid. Review its wallet entries to reverse credits.', 409);
    const [before] = await tx`SELECT decision FROM referral_reviews WHERE userId=${userId}`;
    await tx`DELETE FROM referral_reviews WHERE userId=${userId}`;
    await tx`INSERT INTO referral_reviews ${tx([{ userId, ...input, actorId: c.get('adminUserId'), updatedAt: new Date().toISOString() }])}`;
    await log(c, tx, 'referral.review', {
      targetUserId: userId,
      before: before?.decision ?? 'pending',
      after: input.decision,
      reason: input.reason,
    });
  });
  if (input.decision === 'approved') await finalizePendingReferral(c, userId);
  const [paid] = await client`SELECT id FROM referrals WHERE referredUserId=${userId}`;
  return c.json({ ok: true, awarded: !!paid });
});

router.get('/teams', async (c) => {
  const { client } = c.get('db');
  const { page, offset, q } = paging(c);
  const [items, [count]] = await Promise.all([
    client`SELECT t.id,t.name,t.packageId,t.ownerUserId,t.creditsCents,t.extraMemoryMb,t.extraDiskMb,t.extraCpuPercent,t.extraServerSlots,u.username AS owner,u.email,(SELECT COUNT(*) FROM servers s WHERE s.tenantId=t.id) AS servers,(SELECT COUNT(*) FROM tenant_members m WHERE m.tenantId=t.id) AS members FROM tenants t JOIN users u ON u.id=t.ownerUserId WHERE LOWER(t.name) LIKE ${q} OR LOWER(COALESCE(u.username,'')) LIKE ${q} OR LOWER(u.email) LIKE ${q} ORDER BY t.createdAt DESC,t.id LIMIT 25 OFFSET ${offset}`,
    client`SELECT COUNT(*) AS total FROM tenants t JOIN users u ON u.id=t.ownerUserId WHERE LOWER(t.name) LIKE ${q} OR LOWER(COALESCE(u.username,'')) LIKE ${q} OR LOWER(u.email) LIKE ${q}`,
  ]);
  return c.json({ items, total: Number(count.total), page, packages: c.get('config').packages?.items ?? {} });
});
router.get('/teams/:id', async (c) => {
  const { client } = c.get('db');
  const id = c.req.param('id');
  const [team] = await client`SELECT id,name,packageId,ownerUserId FROM tenants WHERE id=${id}`;
  if (!team) throw new WalletError('Team not found', 404);
  const [members, roles] = await Promise.all([
    client`SELECT m.userId,m.role,u.username,u.email FROM tenant_members m JOIN users u ON u.id=m.userId WHERE m.tenantId=${id} ORDER BY u.username`,
    client`SELECT id,name,description,permissions,serverIds,dashboardSections FROM tenant_roles WHERE tenantId=${id}`,
  ]);
  return c.json({ team, members, roles });
});
router.post('/teams/:id/package', async (c) => {
  const { packageId, reason } = await body(
    c,
    z.object({ packageId: z.string().min(1).max(64), reason: reasonSchema }).strict(),
  );
  const { client } = c.get('db');
  const id = c.req.param('id');
  if (!c.get('config').packages?.items?.[packageId]) throw new WalletError('Unknown package');
  const pkg = await getTeamPackage(client, c.get('config'), id, packageId);
  await client.begin(async (handle) => {
    const tx = handle as HeliaDBClient;
    await tx`UPDATE tenants SET updatedAt=updatedAt WHERE id=${id}`;
    const [t] = await tx`SELECT * FROM tenants WHERE id=${id}`;
    if (!t) throw new WalletError('Team not found', 404);
    const [used] =
      await tx`SELECT COALESCE(SUM(memoryMb),0) AS memory,COALESCE(SUM(diskMb),0) AS disk,COALESCE(SUM(cpuPercent),0) AS cpu,COUNT(*) AS servers FROM servers WHERE tenantId=${id}`;
    if (
      pkg.memoryMb + Number(t.extraMemoryMb) < Number(used.memory) ||
      pkg.diskMb + Number(t.extraDiskMb) < Number(used.disk) ||
      pkg.cpuPercent + Number(t.extraCpuPercent) < Number(used.cpu) ||
      pkg.serverSlots + Number(t.extraServerSlots) < Number(used.servers)
    )
      throw new WalletError('Package is too small for the current server allocations.', 409);
    await tx`UPDATE tenants SET packageId=${packageId},updatedAt=${new Date().toISOString()} WHERE id=${id}`;
    await log(c, tx, 'team.package', { before: t.packageId, after: packageId, reason }, id);
  });
  c.get('sseBroadcaster')?.broadcast({ type: 'resources_updated', tenantId: id, data: { tenantId: id } });
  return c.json({ ok: true });
});
router.post('/teams/:id/member', async (c) => {
  const input = await body(c, z.object({ email: z.email(), role: z.string().max(80), reason: reasonSchema }).strict());
  const { client } = c.get('db');
  const id = c.req.param('id');
  const userId = await client.begin(async (handle) => {
    const tx = handle as HeliaDBClient;
    await tx`UPDATE tenants SET updatedAt=updatedAt WHERE id=${id}`;
    const [team] = await tx`SELECT ownerUserId FROM tenants WHERE id=${id}`;
    if (!team) throw new WalletError('Team not found', 404);
    const [u] = await tx`SELECT id,banned FROM users WHERE LOWER(email)=${input.email.toLowerCase()}`;
    if (!u || u.banned) throw new WalletError('Active user not found', 404);
    if (u.id === team.ownerUserId) throw new WalletError('Use ownership transfer to change the team owner.');
    const [custom] =
      await tx`SELECT id FROM tenant_roles WHERE id=${input.role.replace(/^role:/, '')} AND tenantId=${id}`;
    if (!['user', 'admin'].includes(input.role) && !(input.role.startsWith('role:') && custom))
      throw new WalletError('Choose an existing team role.');
    const [before] = await tx`SELECT role FROM tenant_members WHERE tenantId=${id} AND userId=${u.id}`;
    await tx`DELETE FROM tenant_members WHERE tenantId=${id} AND userId=${u.id}`;
    await tx`INSERT INTO tenant_members ${tx([{ tenantId: id, userId: u.id, role: input.role }])}`;
    await log(
      c,
      tx,
      'team.membership',
      { targetUserId: u.id, before: before?.role ?? null, after: input.role, reason: input.reason },
      id,
    );
    return String(u.id);
  });
  broadcastMemberAdded(c, id, c.get('adminUserId'), userId, input.role);
  broadcastMemberRoleUpdated(c, id, c.get('adminUserId'), userId, input.role);
  return c.json({ ok: true });
});
router.post('/teams/:id/member/remove', async (c) => {
  const { userId, reason } = await body(c, z.object({ userId: z.string().min(1), reason: reasonSchema }).strict());
  const { client } = c.get('db');
  const id = c.req.param('id');
  await client.begin(async (handle) => {
    const tx = handle as HeliaDBClient;
    await tx`UPDATE tenants SET updatedAt=updatedAt WHERE id=${id}`;
    const [team] = await tx`SELECT ownerUserId FROM tenants WHERE id=${id}`;
    if (!team) throw new WalletError('Team not found', 404);
    if (team.ownerUserId === userId) throw new WalletError('The owner cannot be removed.');
    await tx`DELETE FROM tenant_members WHERE tenantId=${id} AND userId=${userId}`;
    await log(c, tx, 'team.member.removed', { targetUserId: userId, reason }, id);
  });
  broadcastMemberRemoved(c, id, c.get('adminUserId'), userId);
  return c.json({ ok: true });
});
router.post('/teams/:id/owner', async (c) => {
  const { email, reason } = await body(c, z.object({ email: z.email(), reason: reasonSchema }).strict());
  const { client } = c.get('db');
  const id = c.req.param('id');
  const [linked] = await client`SELECT pteroUserId FROM tenant_ptero_accounts WHERE tenantId=${id}`;
  if (linked && (await c.get('ptero').getUser(Number(linked.pteroUserId))).root_admin)
    throw new WalletError('Teams linked to panel administrators cannot change ownership here.', 403);
  const result = await client.begin(async (handle) => {
    const tx = handle as HeliaDBClient;
    await tx`UPDATE tenants SET updatedAt=updatedAt WHERE id=${id}`;
    const [team] = await tx`SELECT ownerUserId FROM tenants WHERE id=${id}`;
    if (!team) throw new WalletError('Team not found', 404);
    const [u] = await tx`SELECT id,banned FROM users WHERE LOWER(email)=${email.toLowerCase()}`;
    if (!u || u.banned) throw new WalletError('Active user not found', 404);
    if (team.ownerUserId === u.id) throw new WalletError('User is already the owner.');
    // Root panel identities must never be reassigned through ownership changes.
    const [account] = await tx`SELECT pteroUserId FROM tenant_ptero_accounts WHERE tenantId=${id}`;
    if (Number(account?.pteroUserId ?? 0) !== Number(linked?.pteroUserId ?? 0))
      throw new WalletError('Team identity changed. Refresh before retrying.', 409);
    await tx`UPDATE tenants SET ownerUserId=${u.id},updatedAt=${new Date().toISOString()} WHERE id=${id}`;
    await tx`UPDATE tenant_members SET role='user' WHERE tenantId=${id} AND role='owner'`;
    await tx`DELETE FROM tenant_members WHERE tenantId=${id} AND userId=${u.id}`;
    await tx`INSERT INTO tenant_members ${tx([{ tenantId: id, userId: u.id, role: 'owner' }])}`;
    await log(c, tx, 'team.owner', { before: team.ownerUserId, after: u.id, reason }, id);
    return { before: String(team.ownerUserId), after: String(u.id) };
  });
  broadcastMemberRoleUpdated(c, id, c.get('adminUserId'), result.before, 'user');
  broadcastMemberAdded(c, id, c.get('adminUserId'), result.after, 'owner');
  return c.json({ ok: true });
});
router.post('/directory/users/:id/team-limit', async (c) => {
  const { maxTenants, reason } = await body(
    c,
    z.object({ maxTenants: z.number().int().min(0).max(1000).nullable(), reason: reasonSchema }).strict(),
  );
  const { client } = c.get('db');
  const id = c.req.param('id');
  await client.begin(async (handle) => {
    const tx = handle as HeliaDBClient;
    const [u] = await tx`SELECT maxTenants FROM users WHERE id=${id}`;
    if (!u) throw new WalletError('User not found', 404);
    await tx`UPDATE users SET maxTenants=${maxTenants} WHERE id=${id}`;
    await log(c, tx, 'account.team-limit', { targetUserId: id, before: u.maxTenants, after: maxTenants, reason });
  });
  return c.json({ ok: true });
});
router.get('/billing/purchases', async (c) => {
  const { client } = c.get('db');
  const { page, offset, q } = paging(c);
  const state = c.req.query('state') || 'all';
  const [items, [count]] = await Promise.all([
    client`SELECT b.*,t.name AS teamName,u.username AS owner,u.id AS ownerId FROM billing_purchases b JOIN tenants t ON t.id=b.tenantId JOIN users u ON u.id=t.ownerUserId WHERE (LOWER(COALESCE(u.username,'')) LIKE ${q} OR LOWER(t.name) LIKE ${q} OR b.id LIKE ${q}) AND (${state}='all' OR b.status=${state}) ORDER BY b.createdAt DESC,b.id LIMIT 25 OFFSET ${offset}`,
    client`SELECT COUNT(*) AS total FROM billing_purchases b JOIN tenants t ON t.id=b.tenantId JOIN users u ON u.id=t.ownerUserId WHERE (LOWER(COALESCE(u.username,'')) LIKE ${q} OR LOWER(t.name) LIKE ${q} OR b.id LIKE ${q}) AND (${state}='all' OR b.status=${state})`,
  ]);
  return c.json({ items, total: Number(count.total), page, configured: !!c.get('config').billing?.stripe?.secretKey });
});
router.post('/billing/purchases/:id/retry', async (c) => {
  const { reason } = await body(c, z.object({ reason: reasonSchema }).strict());
  const { client } = c.get('db');
  const id = c.req.param('id');
  const [purchase] = await client<PurchaseRow[]>`SELECT * FROM billing_purchases WHERE id=${id}`;
  if (!purchase) throw new WalletError('Purchase not found', 404);
  if (purchase.status === 'paid') return c.json({ ok: true, alreadyPaid: true });
  const key = c.get('config').billing?.stripe?.secretKey;
  if (!key) throw new WalletError('Billing is not configured.');
  const stripe = new Stripe(key, { timeout: 10000, maxNetworkRetries: 1 });
  await log(c, client, 'billing.fulfilment.requested', { purchaseId: id, reason }, purchase.tenantId);
  await verifyRecoverablePurchase(stripe, purchase, c.get('config').billing?.currency || 'usd');
  const balance = await applyCreditsToTenant(c, purchase.tenantId, id);
  broadcastCreditsUpdated(c, purchase.tenantId, balance);
  await log(c, client, 'billing.fulfilment.completed', { purchaseId: id, reason }, purchase.tenantId);
  return c.json({ ok: true, balanceCents: balance });
});
router.get('/controls', async (c) => {
  const { client } = c.get('db');
  return c.json({
    items: await client`SELECT * FROM platform_controls ORDER BY feature,scope`,
    features: featureNames,
    locations: c.get('config').locations?.map((l) => ({ id: l.id, name: l.name })) ?? [],
  });
});
router.post('/controls', async (c) => {
  const input = await body(
    c,
    z
      .object({
        feature: z.enum(featureNames),
        scope: z.string().max(64),
        paused: z.boolean(),
        message: z.string().trim().max(240),
        reason: reasonSchema,
        revision: z.string().nullable(),
      })
      .strict(),
  );
  if (input.paused && input.message.length < 8)
    throw new WalletError('Enter a message users will see while this feature is paused.');
  if (
    input.scope !== 'global' &&
    (!['serverCreation', 'serverTransfers'].includes(input.feature) ||
      !c.get('config').locations?.some((l) => String(l.id) === input.scope))
  )
    throw new WalletError('Choose a valid location or global scope.');
  const { client } = c.get('db');
  const id = `${input.feature}:${input.scope}`;
  await client.begin(async (handle) => {
    const tx = handle as HeliaDBClient;
    await tx`UPDATE platform_controls SET updatedAt=updatedAt WHERE id=${id}`;
    const [before] = await tx`SELECT * FROM platform_controls WHERE id=${id}`;
    if ((before?.revision ?? null) !== input.revision)
      throw new WalletError('This control changed. Refresh before saving.', 409);
    await tx`DELETE FROM platform_controls WHERE id=${id}`;
    await tx`INSERT INTO platform_controls ${tx([{ ...input, id, revision: randomUUID(), actorId: c.get('adminUserId'), updatedAt: new Date().toISOString() }])}`;
    if (input.feature === 'afk' && input.paused) await tx`DELETE FROM afk_sessions`;
    await log(c, tx, 'platform.control', { before: before ?? null, after: input, reason: input.reason });
  });
  return c.json({ ok: true });
});
export default router;
