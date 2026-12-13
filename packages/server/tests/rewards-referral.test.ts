/**
 * Rewards referral flow tests.
 *
 * Hermetic: a fake Pterodactyl panel is served via Bun.serve (registration
 * creates a tenant user on the panel), and Discord guild-membership lookups
 * (lib/discord-verification.ts) are intercepted via a fetch mock so the
 * Discord-verified referral award path can be exercised without live network.
 *
 * The app is booted via createApp directly (same knobs as makeTestApp through
 * makeTestConfig) so the test can flip users.discordId — the only way a user
 * acquires a discordId in production is the Discord OAuth link flow, which is
 * not testable hermetically.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { makeTestConfig } from './helpers';
import { createApp } from '../index';
import { REFERRAL_NEW_USER_CENTS, REFERRAL_REFERRER_CENTS } from '../lib/rewards/constants';
import { finalizePendingReferral } from '../lib/auth/registration';
import type { Context } from 'hono';
import type { AppEnv } from '../lib/hono-env';

const DISCORD_GUILD_ID = '424242424242424242';
const originalFetch = globalThis.fetch;

/** Discord snowflakes the fake Discord API treats as guild members. */
const guildMembers = new Set<string>();

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

/** Minimal fake panel: enough for startup egg sync + tenant user lifecycle. */
function startFakePanel() {
  let nextPanelUserId = 1;
  return Bun.serve({
    port: 0,
    fetch(req) {
      const pathname = new URL(req.url).pathname;
      if (req.method === 'GET' && pathname === '/api/application/nests') {
        return jsonResponse({ data: [] });
      }
      if (req.method === 'GET' && /^\/api\/application\/nests\/\d+\/eggs$/.test(pathname)) {
        return jsonResponse({ data: [] });
      }
      if (req.method === 'GET' && pathname === '/api/application/servers') {
        return jsonResponse({ data: [] });
      }
      if (req.method === 'POST' && pathname === '/api/application/users') {
        return jsonResponse({ object: 'user', attributes: { id: nextPanelUserId++ } }, 201);
      }
      if (req.method === 'DELETE' && /^\/api\/application\/users\/\d+$/.test(pathname)) {
        return new Response(null, { status: 204 });
      }
      return jsonResponse({ error: 'Unhandled fake panel path', path: pathname }, 501);
    },
  });
}

/** Intercept Discord guild-member lookups; everything else passes through. */
function installDiscordFetchMock() {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : input instanceof Request
            ? input.url
            : String(input);
    const match = url.match(/^https:\/\/discord\.com\/api\/guilds\/([^/]+)\/members\/([^/?]+)$/);
    if (match) {
      const [, guildId, memberId] = match;
      if (guildId === DISCORD_GUILD_ID && guildMembers.has(memberId)) {
        return jsonResponse({ user: { id: memberId } });
      }
      return jsonResponse({ message: 'Unknown Member', code: 10007 }, 404);
    }
    return originalFetch(input, init);
  }) as typeof fetch;
}

let panel: ReturnType<typeof startFakePanel>;
let boot: Awaited<ReturnType<typeof createApp>>;
let fetcher: (request: Request) => Promise<Response>;

beforeAll(async () => {
  installDiscordFetchMock();
  panel = startFakePanel();
  const cfg = await makeTestConfig({
    pterodactyl: {
      url: `http://127.0.0.1:${panel.port}`,
      apiKey: 'test-app-key',
      clientKey: 'test-client-key',
    },
    discord: { botToken: 'test-bot-token', guildId: DISCORD_GUILD_ID },
  });
  boot = await createApp({ config: cfg, serve: false });
  boot.jobs.stop();
  fetcher = (request: Request) => Promise.resolve(boot.app.fetch(request));
});

afterAll(() => {
  globalThis.fetch = originalFetch;
  panel.stop(true);
});

// ---------- typed response shapes ----------

interface ReferralInfoResponse {
  referralCode: string;
  referralLink: string;
  totalReferred: number;
  totalEarnedCents: number;
}

interface ReferralListItem {
  id: string;
  referredUserId: string;
  referredTenantId: string | null;
  referredName: string;
  referredTenantName: string;
  referrerCreditsCents: number;
  referredCreditsCents: number;
  createdAt: string;
}

interface WalletTransactionItem {
  id: string;
  tenantId: string;
  amountCents: number;
  type: string;
  description: string | null;
}

interface ErrorResponse {
  error?: string;
}

// ---------- helpers ----------

let nextSnowflake = 1;
function uniqueSnowflake(): string {
  return `9000000000000${(nextSnowflake++).toString().padStart(5, '0')}`;
}

interface RegisteredUser {
  token: string;
  userId: string;
  email: string;
  username: string;
}

async function registerUser(referralCode?: string): Promise<RegisteredUser> {
  const suffix = Math.random().toString(36).slice(2, 10);
  const email = `ref_${suffix}@test.com`;
  const username = `ref_${suffix}`;
  const body: Record<string, string> = { email, username, password: 'P@ssw0rd123' };
  if (referralCode) body.referralCode = referralCode;
  const res = await fetcher(
    new Request('http://test/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  );
  expect(res.status).toBe(201);
  const json = (await res.json()) as { token: string; userId: string };
  return { token: json.token, userId: json.userId, email, username };
}

async function getDefaultTenantId(token: string): Promise<string> {
  const res = await fetcher(new Request('http://test/tenants', { headers: { Authorization: `Bearer ${token}` } }));
  expect(res.status).toBe(200);
  const json = (await res.json()) as { items: Array<{ id: string }> };
  expect(json.items.length).toBeGreaterThan(0);
  return json.items[0].id;
}

/** Link a Discord account to the user (and optionally place them in the guild). */
async function linkDiscord(userId: string, opts?: { inGuild?: boolean }): Promise<string> {
  const snowflake = uniqueSnowflake();
  await boot.db.client`UPDATE users SET discordId = ${snowflake} WHERE id = ${userId}`;
  if (opts?.inGuild !== false) guildMembers.add(snowflake);
  return snowflake;
}

async function fetchReferralInfo(
  token: string,
  tenantId: string,
  headers: Record<string, string> = {},
): Promise<Response> {
  return fetcher(
    new Request(`http://test/tenants/${tenantId}/rewards/referral`, {
      headers: { Authorization: `Bearer ${token}`, ...headers },
    }),
  );
}

async function getReferralInfo(token: string, tenantId: string): Promise<ReferralInfoResponse> {
  const res = await fetchReferralInfo(token, tenantId);
  expect(res.status).toBe(200);
  return (await res.json()) as ReferralInfoResponse;
}

async function listReferrals(token: string, tenantId: string): Promise<ReferralListItem[]> {
  const res = await fetcher(
    new Request(`http://test/tenants/${tenantId}/rewards/referrals`, {
      headers: { Authorization: `Bearer ${token}` },
    }),
  );
  expect(res.status).toBe(200);
  const json = (await res.json()) as { items: ReferralListItem[] };
  return json.items;
}

async function getBalanceCents(token: string, tenantId: string): Promise<number> {
  const res = await fetcher(
    new Request(`http://test/tenants/${tenantId}/wallet`, {
      headers: { Authorization: `Bearer ${token}` },
    }),
  );
  expect(res.status).toBe(200);
  const json = (await res.json()) as { balanceCents: number };
  return json.balanceCents;
}

async function listWalletTransactions(token: string, tenantId: string): Promise<WalletTransactionItem[]> {
  const res = await fetcher(
    new Request(`http://test/tenants/${tenantId}/wallet/transactions`, {
      headers: { Authorization: `Bearer ${token}` },
    }),
  );
  expect(res.status).toBe(200);
  const json = (await res.json()) as { items: WalletTransactionItem[] };
  return json.items;
}

// Public rewards routes are only reachable under the /api mount: the root app
// forwards just API_ROUTE_PREFIXES (lib/frontend.ts), which excludes /rewards.
async function claimReferral(token: string | null, referralCode?: string): Promise<Response> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  return fetcher(
    new Request('http://test/api/rewards/referral/claim', {
      method: 'POST',
      headers,
      body: JSON.stringify(referralCode ? { referralCode } : {}),
    }),
  );
}

/** Register a user, link Discord (in guild), and return their referral code too. */
async function makeVerifiedUser(): Promise<RegisteredUser & { tenantId: string; code: string }> {
  const user = await registerUser();
  await linkDiscord(user.userId);
  const tenantId = await getDefaultTenantId(user.token);
  const info = await getReferralInfo(user.token, tenantId);
  return { ...user, tenantId, code: info.referralCode };
}

// ---------- tests ----------

describe('referral info endpoint', () => {
  test('returns a stable referral code, link, and zeroed stats for a fresh tenant', async () => {
    const user = await registerUser();
    const tenantId = await getDefaultTenantId(user.token);

    const first = await getReferralInfo(user.token, tenantId);
    expect(first.referralCode).toMatch(/^[A-Z0-9_-]{6,8}$/);
    expect(first.referralLink.endsWith(`/register?ref=${first.referralCode}`)).toBe(true);
    expect(first.totalReferred).toBe(0);
    expect(first.totalEarnedCents).toBe(0);

    // The code is persisted: a second fetch returns the identical code.
    const second = await getReferralInfo(user.token, tenantId);
    expect(second.referralCode).toBe(first.referralCode);
  });

  test('builds the public link from forwarded headers and strips the api. host prefix', async () => {
    const user = await registerUser();
    const tenantId = await getDefaultTenantId(user.token);

    const res = await fetchReferralInfo(user.token, tenantId, {
      'x-forwarded-proto': 'https',
      'x-forwarded-host': 'api.myhost.test',
    });
    expect(res.status).toBe(200);
    const json = (await res.json()) as ReferralInfoResponse;
    expect(json.referralLink).toBe(`https://myhost.test/register?ref=${json.referralCode}`);
  });

  test('referral info and referrals list are forbidden for non-members', async () => {
    const owner = await registerUser();
    const outsider = await registerUser();
    const tenantId = await getDefaultTenantId(owner.token);

    const infoRes = await fetchReferralInfo(outsider.token, tenantId);
    expect(infoRes.status).toBe(403);

    const listRes = await fetcher(
      new Request(`http://test/tenants/${tenantId}/rewards/referrals`, {
        headers: { Authorization: `Bearer ${outsider.token}` },
      }),
    );
    expect(listRes.status).toBe(403);
  });
});

describe('public referral code validation', () => {
  test('valid code resolves the referrer name, case-insensitively', async () => {
    const user = await registerUser();
    const tenantId = await getDefaultTenantId(user.token);
    const info = await getReferralInfo(user.token, tenantId);

    const exact = await fetcher(new Request(`http://test/api/rewards/referral/${info.referralCode}`));
    expect(exact.status).toBe(200);
    const exactJson = (await exact.json()) as { valid: boolean; referrerName: string };
    expect(exactJson.valid).toBe(true);
    expect(exactJson.referrerName).toBe(user.username);

    const lower = await fetcher(new Request(`http://test/api/rewards/referral/${info.referralCode.toLowerCase()}`));
    expect(lower.status).toBe(200);
    const lowerJson = (await lower.json()) as { valid: boolean };
    expect(lowerJson.valid).toBe(true);
  });

  test('unknown code returns 404 with valid:false', async () => {
    const res = await fetcher(new Request('http://test/api/rewards/referral/ZZZZZZ99'));
    expect(res.status).toBe(404);
    const json = (await res.json()) as { valid: boolean };
    expect(json.valid).toBe(false);
  });
});

describe('referral claim awards', () => {
  test('claim credits referrer and referred per constants and writes a referrals row', async () => {
    const referrer = await makeVerifiedUser();
    const referred = await registerUser();
    await linkDiscord(referred.userId);
    const referredTenantId = await getDefaultTenantId(referred.token);

    const referrerBalanceBefore = await getBalanceCents(referrer.token, referrer.tenantId);
    const referredBalanceBefore = await getBalanceCents(referred.token, referredTenantId);

    const res = await claimReferral(referred.token, referrer.code);
    expect(res.status).toBe(200);
    const json = (await res.json()) as { ok: boolean; creditsAwarded: number };
    expect(json.ok).toBe(true);
    expect(json.creditsAwarded).toBe(REFERRAL_NEW_USER_CENTS);

    // Balances move by exactly the configured amounts.
    expect(await getBalanceCents(referred.token, referredTenantId)).toBe(
      referredBalanceBefore + REFERRAL_NEW_USER_CENTS,
    );
    expect(await getBalanceCents(referrer.token, referrer.tenantId)).toBe(
      referrerBalanceBefore + REFERRAL_REFERRER_CENTS,
    );

    // Referrals list shape for the referrer's tenant.
    const items = await listReferrals(referrer.token, referrer.tenantId);
    expect(items.length).toBe(1);
    const row = items[0];
    expect(row.id).toBeTruthy();
    expect(row.referredUserId).toBe(referred.userId);
    expect(row.referredTenantId).toBe(referredTenantId);
    expect(row.referredName).toBe(referred.username);
    expect(row.referredTenantName).toBe('Default');
    expect(row.referrerCreditsCents).toBe(REFERRAL_REFERRER_CENTS);
    expect(row.referredCreditsCents).toBe(REFERRAL_NEW_USER_CENTS);
    expect(row.createdAt).toBeTruthy();

    // Aggregate stats reflect the award.
    const info = await getReferralInfo(referrer.token, referrer.tenantId);
    expect(info.totalReferred).toBe(1);
    expect(info.totalEarnedCents).toBe(REFERRAL_REFERRER_CENTS);

    // Wallet transactions record both bonuses.
    const referredTxns = await listWalletTransactions(referred.token, referredTenantId);
    const signupBonus = referredTxns.find((t) => t.description === 'Referral signup bonus');
    expect(signupBonus?.amountCents).toBe(REFERRAL_NEW_USER_CENTS);
    expect(signupBonus?.type).toBe('adjustment');

    const referrerTxns = await listWalletTransactions(referrer.token, referrer.tenantId);
    const referrerBonus = referrerTxns.find((t) => t.description === 'Referral bonus');
    expect(referrerBonus?.amountCents).toBe(REFERRAL_REFERRER_CENTS);
  });

  test('a user can only ever claim one referral (idempotent award path)', async () => {
    const referrerA = await makeVerifiedUser();
    const referrerB = await makeVerifiedUser();
    const referred = await registerUser();
    await linkDiscord(referred.userId);
    const referredTenantId = await getDefaultTenantId(referred.token);

    const first = await claimReferral(referred.token, referrerA.code);
    expect(first.status).toBe(200);
    const balanceAfterFirst = await getBalanceCents(referred.token, referredTenantId);

    // Replaying the identical claim is rejected.
    const replay = await claimReferral(referred.token, referrerA.code);
    expect(replay.status).toBe(400);
    const replayJson = (await replay.json()) as ErrorResponse;
    expect(replayJson.error).toBe('You have already claimed a referral');

    // Claiming a different referrer's code is rejected too.
    const other = await claimReferral(referred.token, referrerB.code);
    expect(other.status).toBe(400);

    // No duplicate referrals row and no double credit.
    expect(await getBalanceCents(referred.token, referredTenantId)).toBe(balanceAfterFirst);
    const itemsA = await listReferrals(referrerA.token, referrerA.tenantId);
    expect(itemsA.filter((r) => r.referredUserId === referred.userId).length).toBe(1);
    const itemsB = await listReferrals(referrerB.token, referrerB.tenantId);
    expect(itemsB.length).toBe(0);
    const infoA = await getReferralInfo(referrerA.token, referrerA.tenantId);
    expect(infoA.totalReferred).toBe(1);
    expect(infoA.totalEarnedCents).toBe(REFERRAL_REFERRER_CENTS);
  });

  test('claiming your own code is rejected as invalid', async () => {
    const user = await makeVerifiedUser();
    const res = await claimReferral(user.token, user.code);
    expect(res.status).toBe(404);
    const json = (await res.json()) as ErrorResponse;
    expect(json.error).toBe('Invalid referral code');
  });

  test('unknown code is 404 and missing code is 400', async () => {
    const user = await registerUser();
    await linkDiscord(user.userId);

    const unknown = await claimReferral(user.token, 'NOPE99');
    expect(unknown.status).toBe(404);
    const unknownJson = (await unknown.json()) as ErrorResponse;
    expect(unknownJson.error).toBe('Invalid referral code');

    const missing = await claimReferral(user.token);
    expect(missing.status).toBe(400);
    const missingJson = (await missing.json()) as ErrorResponse;
    expect(missingJson.error).toBe('Referral code required');
  });

  test('claim requires authentication', async () => {
    const res = await claimReferral(null, 'ABCDEF');
    expect(res.status).toBe(401);
  });

  test('claimant must have a linked Discord account', async () => {
    const referrer = await makeVerifiedUser();
    const unlinked = await registerUser();

    const res = await claimReferral(unlinked.token, referrer.code);
    expect(res.status).toBe(403);
    const json = (await res.json()) as ErrorResponse;
    expect(json.error).toBe('Discord account must be linked to use referrals');
  });

  test('claimant must be a member of the Discord guild', async () => {
    const referrer = await makeVerifiedUser();
    const outsideGuild = await registerUser();
    await linkDiscord(outsideGuild.userId, { inGuild: false });

    const res = await claimReferral(outsideGuild.token, referrer.code);
    expect(res.status).toBe(403);
    const json = (await res.json()) as ErrorResponse;
    expect(json.error).toBe('You must be in the Nexus-Schokr Discord server to use referrals');
  });

  test('referrer must be Discord verified for the claim to succeed', async () => {
    // Referrer never links Discord; their code still exists and validates publicly.
    const referrer = await registerUser();
    const referrerTenantId = await getDefaultTenantId(referrer.token);
    const info = await getReferralInfo(referrer.token, referrerTenantId);

    const referred = await registerUser();
    await linkDiscord(referred.userId);

    const res = await claimReferral(referred.token, info.referralCode);
    expect(res.status).toBe(403);
    const json = (await res.json()) as ErrorResponse;
    expect(json.error).toBe('Referrer is not Discord verified');

    expect(await listReferrals(referrer.token, referrerTenantId)).toEqual([]);
  });
});

describe('register with referralCode', () => {
  const finalize = (userId: string) =>
    finalizePendingReferral(
      {
        get: (key: string) => (key === 'db' ? boot.db : key === 'config' ? boot.config : undefined),
      } as unknown as Context<AppEnv>,
      userId,
    );

  test('registration pays nothing; Discord verification pays both sides exactly once', async () => {
    const referrer = await makeVerifiedUser();
    const referrerBalanceBefore = await getBalanceCents(referrer.token, referrer.tenantId);

    const referred = await registerUser(referrer.code);
    const referredTenantId = await getDefaultTenantId(referred.token);

    expect(await getBalanceCents(referred.token, referredTenantId)).toBe(0);
    expect(await getBalanceCents(referrer.token, referrer.tenantId)).toBe(referrerBalanceBefore);
    expect(await listReferrals(referrer.token, referrer.tenantId)).toEqual([]);

    await finalize(referred.userId);
    expect(await getBalanceCents(referred.token, referredTenantId)).toBe(0);
    await linkDiscord(referred.userId);
    await finalize(referred.userId);
    await finalize(referred.userId);

    expect(await getBalanceCents(referred.token, referredTenantId)).toBe(REFERRAL_NEW_USER_CENTS);
    expect(await getBalanceCents(referrer.token, referrer.tenantId)).toBe(
      referrerBalanceBefore + REFERRAL_REFERRER_CENTS,
    );

    const items = await listReferrals(referrer.token, referrer.tenantId);
    expect(items.length).toBe(1);
    expect(items[0].referredUserId).toBe(referred.userId);
    expect(items[0].referredTenantId).toBe(referredTenantId);

    // A later manual claim must not pay the same signup again.
    const replay = await claimReferral(referred.token, referrer.code);
    expect(replay.status).toBe(400);
    const replayJson = (await replay.json()) as ErrorResponse;
    expect(replayJson.error).toBe('You have already claimed a referral');
    expect(await getBalanceCents(referred.token, referredTenantId)).toBe(REFERRAL_NEW_USER_CENTS);
  });

  test('register with an unverified referrer code awards nothing; claim route still works once verified', async () => {
    // Referrer has no Discord linked at registration time.
    const referrer = await registerUser();
    const referrerTenantId = await getDefaultTenantId(referrer.token);
    const info = await getReferralInfo(referrer.token, referrerTenantId);

    const referred = await registerUser(info.referralCode);
    const referredTenantId = await getDefaultTenantId(referred.token);

    // Registration succeeds, but no referral row and no credits on either side.
    expect(await getBalanceCents(referred.token, referredTenantId)).toBe(0);
    expect(await listReferrals(referrer.token, referrerTenantId)).toEqual([]);

    // Once both sides are Discord-verified, the claim route completes the award.
    await linkDiscord(referrer.userId);
    await linkDiscord(referred.userId);
    await finalize(referred.userId);
    expect(await getBalanceCents(referred.token, referredTenantId)).toBe(REFERRAL_NEW_USER_CENTS);
    const claim = await claimReferral(referred.token, info.referralCode);
    expect(claim.status).toBe(400);
    expect(await getBalanceCents(referred.token, referredTenantId)).toBe(REFERRAL_NEW_USER_CENTS);
  });

  test('one Discord identity cannot claim referral credits on a second account', async () => {
    const referrer = await makeVerifiedUser();
    const first = await registerUser(referrer.code);
    const discordId = await linkDiscord(first.userId);
    await finalize(first.userId);
    const firstTenantId = await getDefaultTenantId(first.token);
    expect(await getBalanceCents(first.token, firstTenantId)).toBe(REFERRAL_NEW_USER_CENTS);

    // Simulate the original account being removed before the identity is linked again.
    await boot.db.client`UPDATE users SET discordId = NULL WHERE id = ${first.userId}`;
    const second = await registerUser(referrer.code);
    await boot.db.client`UPDATE users SET discordId = ${discordId} WHERE id = ${second.userId}`;
    await finalize(second.userId);
    const secondTenantId = await getDefaultTenantId(second.token);
    expect(await getBalanceCents(second.token, secondTenantId)).toBe(0);
    expect((await listReferrals(referrer.token, referrer.tenantId)).length).toBe(1);
  });
});
