/**
 * Tests for modules/rewards/routes/daily.ts:
 *   GET  /tenants/:tenantId/rewards        (status: canClaim, streak, bonus preview)
 *   POST /tenants/:tenantId/rewards/claim  (daily claim with streak bonuses)
 *
 * Hermetic: boots the app on sqlite :memory: with a faked Pterodactyl panel
 * (registration creates a tenant user on the panel — no live network).
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { createApp } from '../index';
import { makeTestConfig } from './helpers';
import {
  DAILY_REWARD_CENTS,
  STREAK_BONUS_PER_DAY_CENTS,
  STREAK_BONUS_MAX_CENTS,
  AFK_RATE_PER_MINUTE_CENTS,
} from '../lib/rewards/constants';

const PTERO_BASE = 'https://fake-panel.rewards-daily.test';
const originalFetch = globalThis.fetch;

function setupFakePtero() {
  let nextUserId = 1;
  const json = (data: unknown, status = 200) =>
    new Response(JSON.stringify(data), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : input instanceof Request
            ? input.url
            : String(input);
    if (!url.startsWith(PTERO_BASE)) {
      return originalFetch(input, init);
    }
    const { pathname } = new URL(url);
    const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();

    // Startup egg-sync / reconcile jobs
    if (method === 'GET' && pathname === '/api/application/nests') return json({ data: [] });
    if (method === 'GET' && pathname === '/api/application/servers') return json({ data: [] });
    // Registration creates a tenant user on the panel
    if (method === 'POST' && pathname === '/api/application/users') {
      return json({ object: 'user', attributes: { id: nextUserId++ } }, 201);
    }
    if (method === 'DELETE' && /^\/api\/application\/users\/\d+$/.test(pathname)) {
      return new Response(null, { status: 204 });
    }
    return json({ error: 'Unhandled fake Pterodactyl path', method, pathname }, 501);
  }) as typeof fetch;
}

type CreatedApp = Awaited<ReturnType<typeof createApp>>;
let app: CreatedApp['app'];
let client: CreatedApp['db']['client'];

beforeAll(async () => {
  setupFakePtero();
  const cfg = await makeTestConfig({
    pterodactyl: { url: PTERO_BASE, apiKey: 'test-app-key', clientKey: 'test-client-key' },
  });
  const created = await createApp({ config: cfg, serve: false });
  created.jobs.stop();
  app = created.app;
  client = created.db.client;
});

afterAll(() => {
  globalThis.fetch = originalFetch;
});

// ---------------------------------------------------------------------------
// HTTP helpers
// ---------------------------------------------------------------------------

interface DailyStatus {
  daily: {
    canClaim: boolean;
    lastClaimISO: string | null;
    currentStreak: number;
    nextStreak: number;
    baseRewardCents: number;
    streakBonusCents: number;
    totalRewardCents: number;
  };
  afk: {
    activeCount: number;
    ratePerMinuteCents: number;
    partyMultiplier: number;
    estimatedPerMinuteCents: number;
  };
}

interface ClaimResponse {
  ok: boolean;
  balanceCents: number;
  baseRewardCents: number;
  streakBonusCents: number;
  totalRewardCents: number;
  newStreak: number;
}

interface WalletTransactionItem {
  id: string;
  amountCents: number;
  type: string;
  description: string | null;
}

function api(path: string, token?: string, init?: RequestInit): Promise<Response> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  return Promise.resolve(app.fetch(new Request(`http://test${path}`, { ...init, headers })));
}

async function registerUser(): Promise<{ token: string }> {
  const email = `rd_${Math.random().toString(36).slice(2)}@test.com`;
  const username = `rd_${Math.random().toString(36).slice(2, 10)}`;
  const res = await api('/auth/register', undefined, {
    method: 'POST',
    body: JSON.stringify({ email, username, password: 'P@ssw0rd123' }),
  });
  expect(res.status).toBe(201);
  const json = (await res.json()) as { token: string };
  expect(json.token).toBeTruthy();
  return { token: json.token };
}

async function defaultTenantId(token: string): Promise<string> {
  const res = await api('/tenants', token);
  expect(res.status).toBe(200);
  const json = (await res.json()) as { items: Array<{ id: string }> };
  expect(json.items[0]?.id).toBeTruthy();
  return json.items[0].id;
}

async function walletBalance(token: string, tenantId: string): Promise<number> {
  const res = await api(`/tenants/${tenantId}/wallet`, token);
  expect(res.status).toBe(200);
  const json = (await res.json()) as { balanceCents: number };
  return json.balanceCents;
}

async function rewardsStatus(token: string, tenantId: string): Promise<DailyStatus> {
  const res = await api(`/tenants/${tenantId}/rewards`, token);
  expect(res.status).toBe(200);
  return (await res.json()) as DailyStatus;
}

async function walletTransactions(token: string, tenantId: string): Promise<WalletTransactionItem[]> {
  const res = await api(`/tenants/${tenantId}/wallet/transactions`, token);
  expect(res.status).toBe(200);
  const json = (await res.json()) as { items: WalletTransactionItem[] };
  return json.items;
}

/** Local midnight in ms — mirrors startOfTodayISO() in lib/rewards/helpers. */
function localMidnightMs(): number {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** Seed an existing streak directly in the DB (no HTTP path can set up "yesterday"). */
async function seedStreak(tenantId: string, streak: number, daysAgo: number): Promise<void> {
  const iso = new Date(localMidnightMs() - daysAgo * 86_400_000).toISOString();
  await client`UPDATE tenants SET currentStreak = ${streak}, lastStreakUpdateISO = ${iso} WHERE id = ${tenantId}`;
}

// ---------------------------------------------------------------------------
// Status endpoint
// ---------------------------------------------------------------------------

describe('GET /tenants/:tenantId/rewards (status)', () => {
  test('fresh tenant: canClaim true, streak 0, base reward with no bonus', async () => {
    const { token } = await registerUser();
    const tenantId = await defaultTenantId(token);

    const status = await rewardsStatus(token, tenantId);
    expect(status.daily.canClaim).toBe(true);
    expect(status.daily.lastClaimISO).toBeNull();
    expect(status.daily.currentStreak).toBe(0);
    expect(status.daily.nextStreak).toBe(1);
    expect(status.daily.baseRewardCents).toBe(DAILY_REWARD_CENTS);
    expect(status.daily.streakBonusCents).toBe(0);
    expect(status.daily.totalRewardCents).toBe(DAILY_REWARD_CENTS);

    expect(status.afk.ratePerMinuteCents).toBe(AFK_RATE_PER_MINUTE_CENTS);
    expect(status.afk.activeCount).toBe(0);
    expect(status.afk.partyMultiplier).toBe(1);
  });

  test('non-member and unauthenticated requests are rejected with 403', async () => {
    const { token } = await registerUser();
    const tenantId = await defaultTenantId(token);
    const { token: otherToken } = await registerUser();

    const asOther = await api(`/tenants/${tenantId}/rewards`, otherToken);
    expect(asOther.status).toBe(403);

    const anonymous = await api(`/tenants/${tenantId}/rewards`);
    expect(anonymous.status).toBe(403);
  });

  test('ongoing streak from yesterday: bonus = streak * STREAK_BONUS_PER_DAY_CENTS', async () => {
    const { token } = await registerUser();
    const tenantId = await defaultTenantId(token);
    await seedStreak(tenantId, 4, 1);

    const status = await rewardsStatus(token, tenantId);
    expect(status.daily.canClaim).toBe(true);
    expect(status.daily.currentStreak).toBe(4);
    expect(status.daily.nextStreak).toBe(5);
    expect(status.daily.streakBonusCents).toBe(4 * STREAK_BONUS_PER_DAY_CENTS);
    expect(status.daily.totalRewardCents).toBe(DAILY_REWARD_CENTS + 4 * STREAK_BONUS_PER_DAY_CENTS);
  });

  test('long streak: bonus is capped at STREAK_BONUS_MAX_CENTS', async () => {
    const { token } = await registerUser();
    const tenantId = await defaultTenantId(token);
    await seedStreak(tenantId, 20, 1);

    const status = await rewardsStatus(token, tenantId);
    expect(20 * STREAK_BONUS_PER_DAY_CENTS).toBeGreaterThan(STREAK_BONUS_MAX_CENTS);
    expect(status.daily.streakBonusCents).toBe(STREAK_BONUS_MAX_CENTS);
    expect(status.daily.totalRewardCents).toBe(DAILY_REWARD_CENTS + STREAK_BONUS_MAX_CENTS);
  });

  test('streak broken (last update >1 day ago) reads as streak 0 with no bonus', async () => {
    const { token } = await registerUser();
    const tenantId = await defaultTenantId(token);
    await seedStreak(tenantId, 6, 3);

    const status = await rewardsStatus(token, tenantId);
    expect(status.daily.currentStreak).toBe(0);
    expect(status.daily.nextStreak).toBe(1);
    expect(status.daily.streakBonusCents).toBe(0);
    expect(status.daily.totalRewardCents).toBe(DAILY_REWARD_CENTS);
    expect(status.daily.canClaim).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Claim endpoint
// ---------------------------------------------------------------------------

describe('POST /tenants/:tenantId/rewards/claim', () => {
  test('first claim credits the base reward, sets streak to 1, and records a transaction', async () => {
    const { token } = await registerUser();
    const tenantId = await defaultTenantId(token);
    const balanceBefore = await walletBalance(token, tenantId);

    const res = await api(`/tenants/${tenantId}/rewards/claim`, token, { method: 'POST' });
    expect(res.status).toBe(200);
    const claim = (await res.json()) as ClaimResponse;
    expect(claim.ok).toBe(true);
    expect(claim.baseRewardCents).toBe(DAILY_REWARD_CENTS);
    expect(claim.streakBonusCents).toBe(0);
    expect(claim.totalRewardCents).toBe(DAILY_REWARD_CENTS);
    expect(claim.newStreak).toBe(1);
    expect(claim.balanceCents).toBe(balanceBefore + DAILY_REWARD_CENTS);

    // Wallet reflects the credit
    expect(await walletBalance(token, tenantId)).toBe(balanceBefore + DAILY_REWARD_CENTS);

    // A 'Daily reward' adjustment transaction exists; no streak bonus tx on first claim
    const txs = await walletTransactions(token, tenantId);
    const dailyTx = txs.find((t) => t.description === 'Daily reward');
    expect(dailyTx).toBeDefined();
    expect(Number(dailyTx?.amountCents)).toBe(DAILY_REWARD_CENTS);
    expect(dailyTx?.type).toBe('adjustment');
    expect(txs.find((t) => (t.description ?? '').startsWith('Streak bonus'))).toBeUndefined();
  });

  test('status flips canClaim to false after a claim and reflects the new streak', async () => {
    const { token } = await registerUser();
    const tenantId = await defaultTenantId(token);

    const before = await rewardsStatus(token, tenantId);
    expect(before.daily.canClaim).toBe(true);

    const res = await api(`/tenants/${tenantId}/rewards/claim`, token, { method: 'POST' });
    expect(res.status).toBe(200);

    const after = await rewardsStatus(token, tenantId);
    expect(after.daily.canClaim).toBe(false);
    expect(after.daily.lastClaimISO).toBeTruthy();
    expect(new Date(after.daily.lastClaimISO as string).getTime()).not.toBeNaN();
    expect(after.daily.currentStreak).toBe(1);
    expect(after.daily.nextStreak).toBe(2);
    // Tomorrow's preview: bonus for the current 1-day streak
    expect(after.daily.streakBonusCents).toBe(1 * STREAK_BONUS_PER_DAY_CENTS);
    expect(after.daily.totalRewardCents).toBe(DAILY_REWARD_CENTS + STREAK_BONUS_PER_DAY_CENTS);
  });

  test('immediate second claim is rejected and the balance does not change', async () => {
    const { token } = await registerUser();
    const tenantId = await defaultTenantId(token);

    const first = await api(`/tenants/${tenantId}/rewards/claim`, token, { method: 'POST' });
    expect(first.status).toBe(200);
    const balanceAfterFirst = await walletBalance(token, tenantId);

    const second = await api(`/tenants/${tenantId}/rewards/claim`, token, { method: 'POST' });
    expect(second.status).toBe(400);
    const body = (await second.json()) as { error: string };
    expect(body.error).toBe('Already claimed today');

    expect(await walletBalance(token, tenantId)).toBe(balanceAfterFirst);

    // Still exactly one daily-reward transaction
    const txs = await walletTransactions(token, tenantId);
    expect(txs.filter((t) => t.description === 'Daily reward').length).toBe(1);
  });

  test('claim continuing a streak adds the per-day bonus and increments the streak', async () => {
    const { token } = await registerUser();
    const tenantId = await defaultTenantId(token);
    await seedStreak(tenantId, 3, 1);
    const balanceBefore = await walletBalance(token, tenantId);

    const expectedBonus = 3 * STREAK_BONUS_PER_DAY_CENTS;
    const res = await api(`/tenants/${tenantId}/rewards/claim`, token, { method: 'POST' });
    expect(res.status).toBe(200);
    const claim = (await res.json()) as ClaimResponse;
    expect(claim.streakBonusCents).toBe(expectedBonus);
    expect(claim.totalRewardCents).toBe(DAILY_REWARD_CENTS + expectedBonus);
    expect(claim.newStreak).toBe(4);
    expect(claim.balanceCents).toBe(balanceBefore + DAILY_REWARD_CENTS + expectedBonus);

    // Separate streak-bonus transaction with pluralised day count
    const txs = await walletTransactions(token, tenantId);
    const bonusTx = txs.find((t) => t.description === 'Streak bonus (3 days)');
    expect(bonusTx).toBeDefined();
    expect(Number(bonusTx?.amountCents)).toBe(expectedBonus);
  });

  test('claim streak bonus is capped at STREAK_BONUS_MAX_CENTS', async () => {
    const { token } = await registerUser();
    const tenantId = await defaultTenantId(token);
    await seedStreak(tenantId, 15, 1);
    const balanceBefore = await walletBalance(token, tenantId);

    const res = await api(`/tenants/${tenantId}/rewards/claim`, token, { method: 'POST' });
    expect(res.status).toBe(200);
    const claim = (await res.json()) as ClaimResponse;
    expect(claim.streakBonusCents).toBe(STREAK_BONUS_MAX_CENTS);
    expect(claim.totalRewardCents).toBe(DAILY_REWARD_CENTS + STREAK_BONUS_MAX_CENTS);
    expect(claim.newStreak).toBe(16);
    expect(claim.balanceCents).toBe(balanceBefore + DAILY_REWARD_CENTS + STREAK_BONUS_MAX_CENTS);
  });

  test('non-member cannot claim and the owner balance is untouched', async () => {
    const { token } = await registerUser();
    const tenantId = await defaultTenantId(token);
    const { token: otherToken } = await registerUser();
    const balanceBefore = await walletBalance(token, tenantId);

    const res = await api(`/tenants/${tenantId}/rewards/claim`, otherToken, { method: 'POST' });
    expect(res.status).toBe(403);
    expect(await walletBalance(token, tenantId)).toBe(balanceBefore);
  });

  // Regression: the claim handler used to compute streakBonusCents from the
  // raw DB currentStreak without checking expiry, so a broken 6-day streak
  // paid the stale bonus while newStreak reset to 1.
  test('claim after a broken streak does not pay a streak bonus from the stale streak', async () => {
    const { token } = await registerUser();
    const tenantId = await defaultTenantId(token);
    await seedStreak(tenantId, 6, 3); // streak of 6, broken (last update 3 days ago)
    const balanceBefore = await walletBalance(token, tenantId);

    const res = await api(`/tenants/${tenantId}/rewards/claim`, token, { method: 'POST' });
    expect(res.status).toBe(200);
    const claim = (await res.json()) as ClaimResponse;
    expect(claim.newStreak).toBe(1);
    expect(claim.streakBonusCents).toBe(0);
    expect(claim.totalRewardCents).toBe(DAILY_REWARD_CENTS);
    expect(claim.balanceCents).toBe(balanceBefore + DAILY_REWARD_CENTS);

    const txs = await walletTransactions(token, tenantId);
    expect(txs.find((t) => (t.description ?? '').startsWith('Streak bonus'))).toBeUndefined();
  });
});
