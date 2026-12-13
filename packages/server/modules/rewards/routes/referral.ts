/**
 * Referral system routes - referral codes, validation, and rewards
 */
import { requireFeature } from '../../../lib/features';
import { Hono } from 'hono';
import type { Context } from 'hono';
import type { AppEnv } from '../../../lib/hono-env';
import { requireMember, requireAuth } from '../../../lib/rewards/auth';
import { checkEconomyEligibility } from '../../../lib/economy';
import { REFERRAL_NEW_USER_CENTS, REFERRAL_MAX_PER_24H } from '../../../lib/rewards/constants';
import { getOrCreateReferralCode } from '../../../lib/rewards/referral';
import { requireDiscordVerified } from '../../../lib/discord-verification';
import { finalizePendingReferral } from '../../../lib/auth/registration';

const router = new Hono<AppEnv>();
const REFERRAL_CLAIM_MAX_ACCOUNT_AGE_HOURS = 48;

interface CountRow {
  count: number;
}

interface ReferredListRow {
  id: string;
  referredUserId: string;
  referredTenantId: string | null;
  referrerCreditsCents: number;
  referredCreditsCents: number;
  createdAt: string;
  username: string | null;
  email: string | null;
  tenantName: string | null;
}

function resolvePublicOrigin(c: Context<AppEnv>): string {
  const forwardedProto = c.req.header('x-forwarded-proto');
  const forwardedHost = c.req.header('x-forwarded-host');
  if (forwardedProto && forwardedHost) {
    const host = forwardedHost.replace(/^api\./i, '');
    return `${forwardedProto}://${host}`;
  }
  const host = c.req.header('host');
  if (host) return `https://${host.replace(/^api\./i, '')}`;
  try {
    return new URL(c.req.url).origin;
  } catch {}
  const domain = c.get('config').product?.branding.domain;
  return domain ? `https://${domain}` : '';
}

// [GET /tenants/:tenantId/rewards/referral] Get referral link and stats for a tenant
router.get('/tenants/:tenantId/rewards/referral', async (c) => {
  const { client } = c.get('db');
  const tenantId = c.req.param('tenantId');
  const ok = await requireMember(c, tenantId);
  if (!ok) return c.json({ error: 'Forbidden' }, 403);

  const eco = await checkEconomyEligibility(c, ok.userId);
  if (!eco.allowed) return c.json({ error: eco.error }, 403);

  // Get tenant owner
  const [tenant] = await client`SELECT ownerUserId FROM tenants WHERE id = ${tenantId} LIMIT 1`;
  if (!tenant) return c.json({ error: 'Tenant not found' }, 404);

  const referralCode = await getOrCreateReferralCode(client, tenant.ownerUserId);
  const referralLink = `${resolvePublicOrigin(c)}/register?ref=${referralCode}`;

  // Get referral stats
  const [stats] = await client`
    SELECT
      COUNT(*) as totalReferred,
      COALESCE(SUM(referrerCreditsCents), 0) as totalEarnedCents
    FROM referrals
    WHERE referrerUserId = ${tenant.ownerUserId}
  `;

  return c.json({
    referralCode,
    referralLink,
    totalReferred: Number(stats?.totalReferred || 0),
    totalEarnedCents: Number(stats?.totalEarnedCents || 0),
  });
});

// [GET /rewards/referral/:code] Check if referral code is valid (public endpoint)
router.get('/rewards/referral/:code', async (c) => {
  const { client } = c.get('db');
  const code = c.req.param('code');

  const [user] = await client`
    SELECT id, username, email FROM users WHERE referralCode = ${code.toUpperCase()} LIMIT 1
  `;

  if (!user) return c.json({ valid: false }, 404);

  return c.json({
    valid: true,
    referrerName: user.username || user.email || 'Unknown',
  });
});

// [POST /rewards/referral/claim] Claim referral (for existing users)
router.post('/rewards/referral/claim', async (c) => {
  await requireFeature(c.get('db').client, 'referrals');
  const { client } = c.get('db');
  const cfg = c.get('config');
  const sess = await requireAuth(c);
  if (!sess) return c.json({ error: 'Unauthorized' }, 401);

  const eco = await checkEconomyEligibility(c, sess.userId);
  if (!eco.allowed) return c.json({ error: eco.error }, 403);

  const body = await c.req.json().catch(() => ({}));
  const referralCode = (body.referralCode || '').toString().toUpperCase().trim();
  if (!referralCode) return c.json({ error: 'Referral code required' }, 400);

  const claimantVerification = await requireDiscordVerified(client, cfg, sess.userId);
  if (!claimantVerification.ok) return c.json({ error: claimantVerification.error }, 403);

  const [claimantUser] = await client`SELECT createdAt, referredByUserId FROM users WHERE id = ${sess.userId} LIMIT 1`;
  if (!claimantUser?.createdAt) return c.json({ error: 'User not found' }, 404);
  const claimantAgeMs = Date.now() - new Date(claimantUser.createdAt).getTime();
  if (claimantAgeMs > REFERRAL_CLAIM_MAX_ACCOUNT_AGE_HOURS * 60 * 60 * 1000) {
    return c.json({ error: `Referral claim window expired (${REFERRAL_CLAIM_MAX_ACCOUNT_AGE_HOURS}h)` }, 400);
  }

  // Check if user already has a referral
  const [existing] = await client`
    SELECT id FROM referrals WHERE referredUserId = ${sess.userId} LIMIT 1
  `;
  if (existing) return c.json({ error: 'You have already claimed a referral' }, 400);

  // Get referrer
  const [referrer] = await client`
    SELECT id FROM users WHERE referralCode = ${referralCode} AND id <> ${sess.userId} LIMIT 1
  `;
  if (!referrer) return c.json({ error: 'Invalid referral code' }, 404);
  if (claimantUser.referredByUserId && claimantUser.referredByUserId !== referrer.id) {
    return c.json({ error: 'This account already has a pending referral' }, 400);
  }

  const referrerVerification = await requireDiscordVerified(client, cfg, referrer.id);
  if (!referrerVerification.ok) return c.json({ error: 'Referrer is not Discord verified' }, 403);

  const [referrerLimit] = (await client`
    SELECT COUNT(*) as count
    FROM referrals
    WHERE referrerUserId = ${referrer.id}
      AND createdAt >= ${new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()}
  `) as [CountRow?];
  if (Number(referrerLimit?.count || 0) >= REFERRAL_MAX_PER_24H) {
    return c.json({ error: 'Referrer daily limit reached' }, 429);
  }

  // Get user's default tenant
  const [userTenant] = await client`
    SELECT id FROM tenants WHERE ownerUserId = ${sess.userId} LIMIT 1
  `;
  if (!userTenant) return c.json({ error: 'Tenant not found' }, 404);

  try {
    await client`UPDATE users SET referredByUserId = ${referrer.id} WHERE id = ${sess.userId} AND referredByUserId IS NULL`;
    await finalizePendingReferral(c, sess.userId);
    const [awarded] = await client`SELECT id FROM referrals WHERE referredUserId = ${sess.userId} LIMIT 1`;
    if (!awarded) return c.json({ error: 'Referral could not be awarded to this account' }, 409);
    return c.json({ ok: true, creditsAwarded: REFERRAL_NEW_USER_CENTS });
  } catch (e) {
    console.error('[Referrals] Claim error:', e);
    return c.json({ error: 'Failed to claim referral' }, 500);
  }
});

// [GET /tenants/:tenantId/rewards/referrals] List referred users for a tenant
router.get('/tenants/:tenantId/rewards/referrals', async (c) => {
  const { client } = c.get('db');
  const tenantId = c.req.param('tenantId');
  const ok = await requireMember(c, tenantId);
  if (!ok) return c.json({ error: 'Forbidden' }, 403);

  try {
    // Get tenant owner
    const [tenant] = await client`SELECT ownerUserId FROM tenants WHERE id = ${tenantId} LIMIT 1`;
    if (!tenant) return c.json({ error: 'Tenant not found' }, 404);

    const referrals = await client`
      SELECT
        r.id,
        r.referredUserId,
        r.referredTenantId,
        r.referrerCreditsCents,
        r.referredCreditsCents,
        r.createdAt,
        u.username,
        u.email,
        t.name as tenantName
      FROM referrals r
      LEFT JOIN users u ON u.id = r.referredUserId
      LEFT JOIN tenants t ON t.id = r.referredTenantId
      WHERE r.referrerUserId = ${tenant.ownerUserId}
      ORDER BY r.createdAt DESC
      LIMIT 200
    `;

    const items = (referrals as ReferredListRow[]).map((r) => ({
      id: r.id,
      referredUserId: r.referredUserId,
      referredTenantId: r.referredTenantId,
      referredName: r.username || r.email || 'Unknown',
      referredTenantName: r.tenantName || 'Unknown',
      referrerCreditsCents: Number(r.referrerCreditsCents) || 0,
      referredCreditsCents: Number(r.referredCreditsCents) || 0,
      createdAt: r.createdAt,
    }));

    return c.json({ items });
  } catch (e) {
    console.error('[Referrals] Error fetching referrals:', e);
    // If there's a corruption error, return empty list instead of 500
    const err = e as { code?: string; message?: string } | undefined;
    if (err?.code === 'SQLITE_CORRUPT_INDEX' || err?.message?.includes('corrupt')) {
      console.warn('[Referrals] Database index corruption detected, returning empty list');
      return c.json({ items: [] });
    }
    return c.json({ error: 'Failed to fetch referrals' }, 500);
  }
});

export default router;
