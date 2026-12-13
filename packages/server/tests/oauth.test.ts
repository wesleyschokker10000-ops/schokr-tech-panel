/**
 * OAuth flow tests for modules/auth/altare-oauth.ts and modules/auth/discord.ts.
 *
 * Hermetic: the Discord API base URL is hardcoded to https://discord.com/api
 * in lib/oauth/discord.ts (it is NOT configurable), so this suite wraps the
 * network-guard fetch and rewrites discord.com/api requests onto a loopback
 * Bun.serve fake IdP (token + userinfo + guild-member endpoints). The Nexus-Schokr
 * OAuth provider is fully config-driven (oauth.altare.clients) and is driven
 * end-to-end through the real HTTP routes. The app is booted via createApp
 * directly because makeTestConfig overwrites any `oauth` override.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { makeTestApp, makeTestConfig } from './helpers';
import { createApp } from '../index';
import type { OAuthProviderConfig } from '../../types/index';

const originalFetch = globalThis.fetch;

const DISCORD_API_BASE = 'https://discord.com/api';
const DISCORD_CLIENT_ID = 'test-discord-client';
const DISCORD_CLIENT_SECRET = 'test-discord-secret';
const DISCORD_REDIRECT_URI = 'https://console.test/api/auth/discord/callback';
const GUILD_ID = 'guild-123';

const ALTARE_CONF_CLIENT = {
  clientId: 'conf-app',
  clientSecret: 'conf-secret',
  redirectUris: ['https://app.example.com/cb', 'https://app.example.com/cb2'],
  name: 'Confidential App',
};
const ALTARE_PKCE_CLIENT = {
  clientId: 'pkce-app',
  redirectUris: ['https://pkce.example.com/cb'],
};

interface FakeIdpUser {
  id: string;
  username: string;
  global_name: string | null;
  email: string | null;
  avatar: string | null;
}

const D_USER_LINK: FakeIdpUser = {
  id: '123456789012345678',
  username: 'linkerone',
  global_name: 'Linker One',
  email: 'linker1@discord.test',
  avatar: 'abc123hash',
};
const D_USER_FALLBACK_AVATAR: FakeIdpUser = {
  id: '223456789012345678',
  username: 'plainuser',
  global_name: null,
  email: 'plain@discord.test',
  avatar: null,
};
const D_USER_STEAL: FakeIdpUser = {
  id: '323456789012345678',
  username: 'stolen',
  global_name: 'Stolen Account',
  email: 'stolen@discord.test',
  avatar: null,
};

function startFakeIdp() {
  let nextCode = 1;
  const codes = new Map<string, string>();
  const tokens = new Map<string, string>();
  const users = new Map<string, FakeIdpUser>([D_USER_LINK, D_USER_FALLBACK_AVATAR, D_USER_STEAL].map((u) => [u.id, u]));
  const guildMembers = new Set<string>();
  const requests: Array<{ method: string; path: string }> = [];

  const server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    async fetch(req: Request): Promise<Response> {
      const { pathname } = new URL(req.url);
      requests.push({ method: req.method, path: pathname });

      // Paths arrive without the /api prefix: the rewrite strips the full
      // https://discord.com/api base.
      if (req.method === 'POST' && pathname === '/oauth2/token') {
        const form = new URLSearchParams(await req.text());
        const discordUserId = codes.get(form.get('code') ?? '');
        if (
          !discordUserId ||
          form.get('grant_type') !== 'authorization_code' ||
          form.get('client_id') !== DISCORD_CLIENT_ID ||
          form.get('client_secret') !== DISCORD_CLIENT_SECRET
        ) {
          return Response.json({ error: 'invalid_grant' }, { status: 400 });
        }
        codes.delete(form.get('code') ?? '');
        const token = `idp-token-${discordUserId}-${nextCode++}`;
        tokens.set(token, discordUserId);
        return Response.json({ access_token: token, token_type: 'Bearer', expires_in: 3600 });
      }

      if (req.method === 'GET' && pathname === '/users/@me') {
        const auth = req.headers.get('authorization') ?? '';
        const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
        const discordUserId = tokens.get(token);
        const user = discordUserId ? users.get(discordUserId) : undefined;
        if (!user) return Response.json({ message: '401: Unauthorized' }, { status: 401 });
        return Response.json(user);
      }

      const guildMatch = pathname.match(/^\/guilds\/([^/]+)\/members\/([^/]+)$/);
      if (guildMatch && guildMatch[1] === GUILD_ID) {
        const memberId = guildMatch[2];
        if (req.method === 'GET') {
          return guildMembers.has(memberId)
            ? Response.json({ user: { id: memberId } })
            : Response.json({ message: 'Unknown Member', code: 10007 }, { status: 404 });
        }
        if (req.method === 'PUT') {
          guildMembers.add(memberId);
          return Response.json({}, { status: 201 });
        }
      }

      return Response.json({ error: 'Unhandled fake IdP path', path: pathname }, { status: 404 });
    },
  });

  return {
    url: `http://127.0.0.1:${server.port}`,
    codes,
    guildMembers,
    requests,
    issueCode(discordUserId: string): string {
      const code = `idp-code-${nextCode++}`;
      codes.set(code, discordUserId);
      return code;
    },
    stop: () => server.stop(true),
  };
}

/** Rewrite hardcoded discord.com/api requests onto the loopback fake IdP. */
function installDiscordRewrite(idpBase: string) {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : input instanceof Request
            ? input.url
            : String(input);
    if (url.startsWith(DISCORD_API_BASE)) {
      const rewritten = idpBase + url.slice(DISCORD_API_BASE.length);
      if (input instanceof Request) return originalFetch(new Request(rewritten, input), init);
      return originalFetch(rewritten, init);
    }
    return originalFetch(input, init);
  }) as typeof fetch;
}

type DiscordStateRecord = {
  provider: string;
  mode: string;
  userId: string;
  redirect?: string;
  providerRedirectUri?: string;
  createdAt: number;
};

type NexusSchokrCodeRecord = {
  userId: string;
  clientId: string;
  redirectUri: string;
  scope: string;
  codeChallenge: string | null;
  codeChallengeMethod: string | null;
  createdAt: number;
};

let idp: ReturnType<typeof startFakeIdp>;
let boot: Awaited<ReturnType<typeof createApp>>;
let disabledBoot: Awaited<ReturnType<typeof createApp>>;
let defaultApp: Awaited<ReturnType<typeof makeTestApp>>['app'];
let fetcher: (request: Request) => Promise<Response>;

beforeAll(async () => {
  idp = startFakeIdp();
  installDiscordRewrite(idp.url);

  const cfg = await makeTestConfig();
  cfg.oauth = {
    ...cfg.oauth,
    discord: {
      enabled: true,
      clientId: DISCORD_CLIENT_ID,
      clientSecret: DISCORD_CLIENT_SECRET,
      redirectUri: DISCORD_REDIRECT_URI,
      scopes: ['identify', 'email'],
    },
    altare: {
      enabled: true,
      clients: [ALTARE_CONF_CLIENT, ALTARE_PKCE_CLIENT],
    } as unknown as OAuthProviderConfig,
  };
  cfg.discord = { botToken: 'test-bot-token', guildId: GUILD_ID };
  boot = await createApp({ config: cfg, serve: false });
  boot.jobs.stop();
  fetcher = (request: Request) => Promise.resolve(boot.app.fetch(request));

  const disabledCfg = await makeTestConfig();
  disabledCfg.oauth = {
    ...disabledCfg.oauth,
    altare: { enabled: false, clients: [ALTARE_CONF_CLIENT] } as unknown as OAuthProviderConfig,
  };
  disabledBoot = await createApp({ config: disabledCfg, serve: false });
  disabledBoot.jobs.stop();

  // Default helper config: discord disabled, no altare clients configured.
  defaultApp = (await makeTestApp()).app;
});

afterAll(() => {
  globalThis.fetch = originalFetch;
  idp.stop();
});

async function registerUser(): Promise<{ token: string; userId: string }> {
  const suffix = Math.random().toString(36).slice(2, 10);
  const res = await fetcher(
    new Request('http://test.local/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: `oauth_${suffix}@test.com`,
        username: `oauth_${suffix}`,
        password: 'P@ssw0rd123',
      }),
    }),
  );
  expect(res.status).toBe(201);
  return (await res.json()) as { token: string; userId: string };
}

async function beginDiscordLink(token: string): Promise<{ authorizeUrl: URL; state: string }> {
  const res = await fetcher(
    new Request('http://test.local/api/auth/discord/link', {
      headers: { Authorization: `Bearer ${token}` },
    }),
  );
  expect(res.status).toBe(200);
  const { url } = (await res.json()) as { url: string };
  const authorizeUrl = new URL(url);
  return { authorizeUrl, state: authorizeUrl.searchParams.get('state') ?? '' };
}

async function discordCallback(code: string, state: string): Promise<Response> {
  return fetcher(
    new Request(
      `http://test.local/api/auth/discord/callback?code=${encodeURIComponent(code)}&state=${encodeURIComponent(state)}`,
    ),
  );
}

async function getUserRow(userId: string): Promise<{ discordId: string | null; avatarUrl: string | null }> {
  const rows = (await boot.db.client`
    SELECT discordId, avatarUrl FROM users WHERE id = ${userId} LIMIT 1
  `) as Array<{ discordId: string | null; avatarUrl: string | null }>;
  expect(rows.length).toBe(1);
  return rows[0];
}

async function altareAuthorize(token: string | null, params: Record<string, string>): Promise<Response> {
  const qs = new URLSearchParams(params).toString();
  return fetcher(
    new Request(`http://test.local/api/auth/altare/authorize?${qs}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    }),
  );
}

async function altareToken(params: Record<string, string>): Promise<Response> {
  return fetcher(
    new Request('http://test.local/api/auth/altare/token', {
      method: 'POST',
      body: new URLSearchParams(params),
    }),
  );
}

/** Authorize as `token` and return the code from the redirect Location. */
async function altareIssueCode(
  token: string,
  params: Record<string, string>,
): Promise<{ code: string; location: URL }> {
  const res = await altareAuthorize(token, params);
  expect(res.status).toBe(302);
  const location = new URL(res.headers.get('location') ?? '');
  const code = location.searchParams.get('code') ?? '';
  expect(code).not.toBe('');
  return { code, location };
}

describe('discord oauth (modules/auth/discord.ts)', () => {
  test('login is disabled', async () => {
    const res = await fetcher(new Request('http://test.local/api/auth/discord/login'));
    expect(res.status).toBe(403);
    const json = (await res.json()) as { error: string };
    expect(json.error).toContain('disabled');
  });

  test('link requires authentication', async () => {
    const res = await fetcher(new Request('http://test.local/api/auth/discord/link'));
    expect(res.status).toBe(401);
  });

  test('link returns discord authorize URL and stores state in redis', async () => {
    const { token, userId } = await registerUser();
    const { authorizeUrl, state } = await beginDiscordLink(token);

    expect(authorizeUrl.origin).toBe('https://discord.com');
    expect(authorizeUrl.pathname).toBe('/api/oauth2/authorize');
    expect(authorizeUrl.searchParams.get('response_type')).toBe('code');
    expect(authorizeUrl.searchParams.get('client_id')).toBe(DISCORD_CLIENT_ID);
    expect(authorizeUrl.searchParams.get('scope')).toBe('identify email');
    expect(authorizeUrl.searchParams.get('redirect_uri')).toBe(DISCORD_REDIRECT_URI);
    expect(authorizeUrl.searchParams.get('prompt')).toBe('consent');
    expect(state).not.toBe('');

    const record = await boot.redis.getJSON<DiscordStateRecord>(boot.redis.buildKey('oauth', 'state', state));
    expect(record).not.toBeNull();
    expect(record?.provider).toBe('discord');
    expect(record?.mode).toBe('link');
    expect(record?.userId).toBe(userId);
    expect(record?.providerRedirectUri).toBe(DISCORD_REDIRECT_URI);
  });

  test('callback with valid state links account, joins guild, and consumes state', async () => {
    const { token, userId } = await registerUser();
    const { state } = await beginDiscordLink(token);
    const code = idp.issueCode(D_USER_LINK.id);

    const res = await discordCallback(code, state);
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('https://console.test/account?discord_linked=true');

    const row = await getUserRow(userId);
    expect(row.discordId).toBe(D_USER_LINK.id);
    expect(row.avatarUrl).toBe(
      `https://cdn.discordapp.com/avatars/${D_USER_LINK.id}/${D_USER_LINK.avatar}.png?size=128`,
    );

    // Guild auto-join: membership check 404'd, then the bot PUT the member.
    expect(idp.guildMembers.has(D_USER_LINK.id)).toBe(true);
    const putPath = `/guilds/${GUILD_ID}/members/${D_USER_LINK.id}`;
    expect(idp.requests.some((r) => r.method === 'PUT' && r.path === putPath)).toBe(true);

    // State is single-use.
    const stateRecord = await boot.redis.getJSON<DiscordStateRecord>(boot.redis.buildKey('oauth', 'state', state));
    expect(stateRecord).toBeNull();
    const replay = await discordCallback(idp.issueCode(D_USER_LINK.id), state);
    expect(replay.status).toBe(400);
    expect(((await replay.json()) as { error: string }).error).toBe('Invalid state');
  });

  test('callback rejects missing params and unknown state', async () => {
    const missing = await fetcher(new Request('http://test.local/api/auth/discord/callback?code=x'));
    expect(missing.status).toBe(400);
    expect(((await missing.json()) as { error: string }).error).toBe('Invalid callback');

    const unknown = await discordCallback('some-code', 'not-a-real-state');
    expect(unknown.status).toBe(400);
    expect(((await unknown.json()) as { error: string }).error).toBe('Invalid state');
  });

  test('callback surfaces a failed code exchange as 500', async () => {
    const { token } = await registerUser();
    const { state } = await beginDiscordLink(token);

    const res = await discordCallback('bogus-code-the-idp-rejects', state);
    expect(res.status).toBe(500);
    expect(((await res.json()) as { error: string }).error).toBe('Discord token exchange failed');
  });

  test('linking a discord id already linked elsewhere is rejected', async () => {
    const userA = await registerUser();
    const linkA = await beginDiscordLink(userA.token);
    const resA = await discordCallback(idp.issueCode(D_USER_STEAL.id), linkA.state);
    expect(resA.status).toBe(302);
    expect((await getUserRow(userA.userId)).discordId).toBe(D_USER_STEAL.id);

    const userB = await registerUser();
    const linkB = await beginDiscordLink(userB.token);
    const resB = await discordCallback(idp.issueCode(D_USER_STEAL.id), linkB.state);
    expect(resB.status).toBe(409);

    expect((await getUserRow(userB.userId)).discordId).toBeNull();
    expect((await getUserRow(userA.userId)).discordId).toBe(D_USER_STEAL.id);
  });

  test('unlink is blocked while Discord is required; avatarless profiles get the embed fallback', async () => {
    const { token, userId } = await registerUser();
    const { state } = await beginDiscordLink(token);
    const res = await discordCallback(idp.issueCode(D_USER_FALLBACK_AVATAR.id), state);
    expect(res.status).toBe(302);

    const linked = await getUserRow(userId);
    expect(linked.discordId).toBe(D_USER_FALLBACK_AVATAR.id);
    // 223456789012345678 % 5 === 3
    expect(linked.avatarUrl).toBe('https://cdn.discordapp.com/embed/avatars/3.png?size=128');

    const unlink = await fetcher(
      new Request('http://test.local/api/auth/account/unlink', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ provider: 'discord' }),
      }),
    );
    expect(unlink.status).toBe(400);
    expect((await getUserRow(userId)).discordId).toBe(D_USER_FALLBACK_AVATAR.id);
  });

  test('link and callback are 400 when the provider is disabled', async () => {
    const link = await defaultApp.fetch(new Request('http://test.local/api/auth/discord/link'));
    expect(link.status).toBe(400);
    expect(((await link.json()) as { error: string }).error).toBe('Discord OAuth disabled');

    const cb = await defaultApp.fetch(new Request('http://test.local/api/auth/discord/callback?code=x&state=y'));
    expect(cb.status).toBe(400);
  });
});

describe('altare oauth provider (modules/auth/altare-oauth.ts)', () => {
  test('OIDC discovery document derives endpoints from the request host', async () => {
    const res = await fetcher(
      new Request('http://test.local/api/auth/altare/.well-known/openid-configuration', {
        headers: { 'x-forwarded-proto': 'https', 'x-forwarded-host': 'test.local' },
      }),
    );
    expect(res.status).toBe(200);
    const doc = (await res.json()) as Record<string, unknown>;
    expect(doc.issuer).toBe('https://test.local');
    expect(doc.authorization_endpoint).toBe('https://test.local/api/auth/altare/authorize');
    expect(doc.token_endpoint).toBe('https://test.local/api/auth/altare/token');
    expect(doc.userinfo_endpoint).toBe('https://test.local/api/auth/altare/userinfo');
    expect(doc.response_types_supported).toEqual(['code']);
    expect(doc.code_challenge_methods_supported).toEqual(['S256', 'plain']);
  });

  test('docs and openapi endpoints respond', async () => {
    const docs = await fetcher(new Request('http://test.local/api/auth/altare/docs'));
    expect(docs.status).toBe(200);
    expect(docs.headers.get('content-type')).toContain('text/markdown');
    expect(await docs.text()).toContain('# Sign in with Nexus-Schokr');

    const openapi = await fetcher(new Request('http://test.local/api/auth/altare/openapi.json'));
    expect(openapi.status).toBe(200);
    const doc = (await openapi.json()) as { openapi: string; paths: Record<string, unknown> };
    expect(doc.openapi).toBe('3.0.3');
    expect(doc.paths['/token']).toBeDefined();
  });

  test('authorize validates response_type, client and redirect_uri', async () => {
    const { token } = await registerUser();
    const base = {
      client_id: ALTARE_CONF_CLIENT.clientId,
      redirect_uri: ALTARE_CONF_CLIENT.redirectUris[0],
    };

    const badType = await altareAuthorize(token, { ...base, response_type: 'token' });
    expect(badType.status).toBe(400);

    const noClient = await altareAuthorize(token, { response_type: 'code', redirect_uri: base.redirect_uri });
    expect(noClient.status).toBe(400);

    const unknownClient = await altareAuthorize(token, { ...base, response_type: 'code', client_id: 'nope' });
    expect(unknownClient.status).toBe(400);
    expect(((await unknownClient.json()) as { error: string }).error).toBe('Unknown client_id');

    const badRedirect = await altareAuthorize(token, {
      ...base,
      response_type: 'code',
      redirect_uri: 'https://evil.example.com/cb',
    });
    expect(badRedirect.status).toBe(400);
    expect(((await badRedirect.json()) as { error: string }).error).toBe('redirect_uri is not allowed for this client');
  });

  test('authorize redirects unauthenticated users to login with a return path', async () => {
    const res = await altareAuthorize(null, {
      response_type: 'code',
      client_id: ALTARE_CONF_CLIENT.clientId,
      redirect_uri: ALTARE_CONF_CLIENT.redirectUris[0],
      state: 'abc',
    });
    expect(res.status).toBe(302);
    const location = res.headers.get('location') ?? '';
    expect(location.startsWith('/login?from=')).toBe(true);
    const from = decodeURIComponent(location.slice('/login?from='.length));
    expect(from.startsWith('/api/auth/altare/authorize?')).toBe(true);
    expect(from).toContain(`client_id=${ALTARE_CONF_CLIENT.clientId}`);
  });

  test('full code flow: authorize, token exchange, userinfo, replay rejected', async () => {
    const { token, userId } = await registerUser();
    const { code, location } = await altareIssueCode(token, {
      response_type: 'code',
      client_id: ALTARE_CONF_CLIENT.clientId,
      redirect_uri: ALTARE_CONF_CLIENT.redirectUris[0],
      scope: 'openid profile email',
      state: 'state-xyz',
    });

    expect(location.origin + location.pathname).toBe(ALTARE_CONF_CLIENT.redirectUris[0]);
    expect(location.searchParams.get('state')).toBe('state-xyz');

    const record = await boot.redis.getJSON<NexusSchokrCodeRecord>(boot.redis.buildKey('oauth', 'altare', 'code', code));
    expect(record?.userId).toBe(userId);
    expect(record?.clientId).toBe(ALTARE_CONF_CLIENT.clientId);
    expect(record?.redirectUri).toBe(ALTARE_CONF_CLIENT.redirectUris[0]);
    expect(record?.scope).toBe('openid profile email');
    expect(record?.codeChallenge).toBeNull();

    const tokenParams = {
      grant_type: 'authorization_code',
      code,
      client_id: ALTARE_CONF_CLIENT.clientId,
      client_secret: ALTARE_CONF_CLIENT.clientSecret,
      redirect_uri: ALTARE_CONF_CLIENT.redirectUris[0],
    };
    const tokenRes = await altareToken(tokenParams);
    expect(tokenRes.status).toBe(200);
    const tokenJson = (await tokenRes.json()) as {
      access_token: string;
      token_type: string;
      expires_in: number;
      scope: string;
    };
    expect(tokenJson.access_token).not.toBe('');
    expect(tokenJson.token_type).toBe('Bearer');
    expect(tokenJson.expires_in).toBeGreaterThan(0);
    expect(tokenJson.scope).toBe('openid profile email');

    const userinfo = await fetcher(
      new Request('http://test.local/api/auth/altare/userinfo', {
        headers: { Authorization: `Bearer ${tokenJson.access_token}` },
      }),
    );
    expect(userinfo.status).toBe(200);
    const profile = (await userinfo.json()) as {
      sub: string;
      email: string | null;
      preferred_username: string | null;
      name: string | null;
    };
    expect(profile.sub).toBe(userId);
    expect(profile.email).toContain('@test.com');
    expect(profile.preferred_username).not.toBeNull();

    // Codes are single-use.
    const replay = await altareToken(tokenParams);
    expect(replay.status).toBe(400);
    expect(((await replay.json()) as { error: string }).error).toBe('invalid_grant');
  });

  test('token rejects bad grants, clients, secrets and redirect mismatches', async () => {
    const { token } = await registerUser();

    const badGrant = await altareToken({
      grant_type: 'client_credentials',
      code: 'x',
      client_id: ALTARE_CONF_CLIENT.clientId,
      redirect_uri: ALTARE_CONF_CLIENT.redirectUris[0],
    });
    expect(badGrant.status).toBe(400);
    expect(((await badGrant.json()) as { error: string }).error).toBe('unsupported_grant_type');

    const missing = await altareToken({ grant_type: 'authorization_code' });
    expect(missing.status).toBe(400);
    expect(((await missing.json()) as { error: string }).error).toBe('invalid_request');

    // JSON body branch: unknown client.
    const unknownClient = await fetcher(
      new Request('http://test.local/api/auth/altare/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          grant_type: 'authorization_code',
          code: 'x',
          client_id: 'nope',
          redirect_uri: ALTARE_CONF_CLIENT.redirectUris[0],
        }),
      }),
    );
    expect(unknownClient.status).toBe(401);
    expect(((await unknownClient.json()) as { error: string }).error).toBe('invalid_client');

    const badSecret = await altareToken({
      grant_type: 'authorization_code',
      code: 'x',
      client_id: ALTARE_CONF_CLIENT.clientId,
      client_secret: 'wrong-secret',
      redirect_uri: ALTARE_CONF_CLIENT.redirectUris[0],
    });
    expect(badSecret.status).toBe(401);

    const badRedirect = await altareToken({
      grant_type: 'authorization_code',
      code: 'x',
      client_id: ALTARE_CONF_CLIENT.clientId,
      client_secret: ALTARE_CONF_CLIENT.clientSecret,
      redirect_uri: 'https://evil.example.com/cb',
    });
    expect(badRedirect.status).toBe(400);
    expect(((await badRedirect.json()) as { error: string }).error).toBe('invalid_grant');

    const bogusCode = await altareToken({
      grant_type: 'authorization_code',
      code: 'never-issued',
      client_id: ALTARE_CONF_CLIENT.clientId,
      client_secret: ALTARE_CONF_CLIENT.clientSecret,
      redirect_uri: ALTARE_CONF_CLIENT.redirectUris[0],
    });
    expect(bogusCode.status).toBe(400);
    expect(((await bogusCode.json()) as { error: string }).error).toBe('invalid_grant');

    // Code bound to cb must not be redeemable at cb2 even though cb2 is allowed.
    const { code } = await altareIssueCode(token, {
      response_type: 'code',
      client_id: ALTARE_CONF_CLIENT.clientId,
      redirect_uri: ALTARE_CONF_CLIENT.redirectUris[0],
    });
    const mismatch = await altareToken({
      grant_type: 'authorization_code',
      code,
      client_id: ALTARE_CONF_CLIENT.clientId,
      client_secret: ALTARE_CONF_CLIENT.clientSecret,
      redirect_uri: ALTARE_CONF_CLIENT.redirectUris[1],
    });
    expect(mismatch.status).toBe(400);
    expect(((await mismatch.json()) as { error: string }).error).toBe('invalid_grant');
  });

  test('PKCE S256: correct verifier succeeds, wrong or missing verifier fails', async () => {
    const { token, userId } = await registerUser();
    const verifier = 'pkce-test-verifier-0123456789abcdef';
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    const authorizeParams = {
      response_type: 'code',
      client_id: ALTARE_PKCE_CLIENT.clientId,
      redirect_uri: ALTARE_PKCE_CLIENT.redirectUris[0],
      code_challenge: challenge,
      code_challenge_method: 'S256',
    };
    const tokenParams = {
      grant_type: 'authorization_code',
      client_id: ALTARE_PKCE_CLIENT.clientId,
      redirect_uri: ALTARE_PKCE_CLIENT.redirectUris[0],
    };

    const ok = await altareIssueCode(token, authorizeParams);
    const okRes = await altareToken({ ...tokenParams, code: ok.code, code_verifier: verifier });
    expect(okRes.status).toBe(200);
    const okJson = (await okRes.json()) as { access_token: string };
    const sess = await boot.sessions.verify(okJson.access_token);
    expect(sess?.userId).toBe(userId);

    const missing = await altareIssueCode(token, authorizeParams);
    const missingRes = await altareToken({ ...tokenParams, code: missing.code });
    expect(missingRes.status).toBe(400);
    expect(((await missingRes.json()) as { error: string }).error).toBe('invalid_request');

    const wrong = await altareIssueCode(token, authorizeParams);
    const wrongRes = await altareToken({ ...tokenParams, code: wrong.code, code_verifier: 'not-the-verifier' });
    expect(wrongRes.status).toBe(400);
    expect(((await wrongRes.json()) as { error: string }).error).toBe('invalid_grant');
  });

  test('PKCE plain method compares the verifier directly', async () => {
    const { token } = await registerUser();
    const verifier = 'plain-verifier-value';
    const { code } = await altareIssueCode(token, {
      response_type: 'code',
      client_id: ALTARE_PKCE_CLIENT.clientId,
      redirect_uri: ALTARE_PKCE_CLIENT.redirectUris[0],
      code_challenge: verifier,
      code_challenge_method: 'plain',
    });
    const res = await altareToken({
      grant_type: 'authorization_code',
      code,
      client_id: ALTARE_PKCE_CLIENT.clientId,
      redirect_uri: ALTARE_PKCE_CLIENT.redirectUris[0],
      code_verifier: verifier,
    });
    expect(res.status).toBe(200);
  });

  test('userinfo rejects missing and invalid tokens', async () => {
    const missing = await fetcher(new Request('http://test.local/api/auth/altare/userinfo'));
    expect(missing.status).toBe(401);

    const invalid = await fetcher(
      new Request('http://test.local/api/auth/altare/userinfo', {
        headers: { Authorization: 'Bearer not-a-session' },
      }),
    );
    expect(invalid.status).toBe(401);
  });

  test('authorize and token are 400 when altare oauth is disabled', async () => {
    const authorize = await disabledBoot.app.fetch(
      new Request(
        `http://test.local/api/auth/altare/authorize?response_type=code&client_id=${ALTARE_CONF_CLIENT.clientId}&redirect_uri=${encodeURIComponent(ALTARE_CONF_CLIENT.redirectUris[0])}`,
      ),
    );
    expect(authorize.status).toBe(400);
    expect(((await authorize.json()) as { error: string }).error).toBe('Nexus-Schokr OAuth disabled');

    const tokenRes = await disabledBoot.app.fetch(
      new Request('http://test.local/api/auth/altare/token', {
        method: 'POST',
        body: new URLSearchParams({ grant_type: 'authorization_code' }),
      }),
    );
    expect(tokenRes.status).toBe(400);
    expect(((await tokenRes.json()) as { error: string }).error).toBe('Nexus-Schokr OAuth disabled');
  });

  test('authorize is 503 when no clients are configured', async () => {
    const res = await defaultApp.fetch(
      new Request(
        'http://test.local/api/auth/altare/authorize?response_type=code&client_id=x&redirect_uri=https%3A%2F%2Fx.example%2Fcb',
      ),
    );
    expect(res.status).toBe(503);
    expect(((await res.json()) as { error: string }).error).toBe('No Nexus-Schokr OAuth clients configured');
  });
});
