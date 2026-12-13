import { Hono } from 'hono';
import { createHash, randomUUID } from 'node:crypto';
import type { Context } from 'hono';
import type { AppEnv } from '../../lib/hono-env';
import { readSessionCookie } from './routes/cookies';

type NexusSchokrOAuthClient = {
  clientId: string;
  clientSecret?: string;
  redirectUris: string[];
  name?: string;
};

type AuthCodeRecord = {
  userId: string;
  clientId: string;
  redirectUri: string;
  scope: string;
  codeChallenge: string | null;
  codeChallengeMethod: 'S256' | 'plain' | null;
  createdAt: number;
};

/** Raw (unvalidated) client entry as it appears in config.yml under oauth.altare.clients. */
type NexusSchokrOAuthClientConfig = {
  clientId?: unknown;
  clientSecret?: unknown;
  redirectUris?: unknown[];
  name?: unknown;
};

/** Shape of the `oauth.altare` block in config.yml (diverges from the generic OAuthProviderConfig). */
type NexusSchokrOAuthSettings = {
  enabled?: boolean;
  clients?: NexusSchokrOAuthClientConfig[];
};

/** OAuth 2.0 token endpoint request body (json or form-encoded; values unvalidated). */
type TokenRequestBody = Partial<
  Record<'grant_type' | 'code' | 'client_id' | 'client_secret' | 'redirect_uri' | 'code_verifier', unknown>
>;

/** Row projection used by the /userinfo endpoint (users table; nullable per schema.yml). */
interface UserInfoRow {
  id: string;
  email: string | null;
  username: string | null;
  avatarUrl: string | null;
}

const router = new Hono<AppEnv>();

const DOCS_MD = `# Sign in with Nexus-Schokr

Base URL: \`https://api.altare.sh/api/auth/altare\`

## 1) Configure clients in \`config.yml\`

\`\`\`yaml
oauth:
  altare:
    enabled: true
    clients:
      - clientId: "my-app"
        clientSecret: "replace-with-secret"
        redirectUris:
          - "https://app.example.com/auth/callback"
\`\`\`

## 2) Redirect users to authorize

\`\`\`
GET /api/auth/altare/authorize?response_type=code&client_id=my-app&redirect_uri=https%3A%2F%2Fapp.example.com%2Fauth%2Fcallback&scope=openid%20profile%20email&state=xyz&code_challenge=...&code_challenge_method=S256
\`\`\`

If user is not signed in, they are redirected to Nexus-Schokr login first.

## 3) Exchange code for token

\`\`\`bash
curl -X POST https://api.altare.sh/api/auth/altare/token \\
  -H "Content-Type: application/x-www-form-urlencoded" \\
  -d "grant_type=authorization_code&code=CODE&client_id=my-app&client_secret=SECRET&redirect_uri=https%3A%2F%2Fapp.example.com%2Fauth%2Fcallback&code_verifier=..."
\`\`\`

## 4) Fetch profile

\`\`\`bash
curl https://api.altare.sh/api/auth/altare/userinfo \\
  -H "Authorization: Bearer ACCESS_TOKEN"
\`\`\`
`;

const OPENAPI_DOC: Record<string, unknown> = {
  openapi: '3.0.3',
  info: {
    title: 'Nexus-Schokr Sign-In API',
    version: '1.0.0',
    description: 'OAuth 2.0 authorization-code + PKCE for Sign in with Nexus-Schokr.',
  },
  servers: [{ url: 'https://api.altare.sh/api/auth/altare' }],
  components: {
    securitySchemes: {
      bearerAuth: { type: 'http', scheme: 'bearer' },
    },
  },
  paths: {
    '/.well-known/openid-configuration': {
      get: { summary: 'OIDC discovery', responses: { '200': { description: 'OK' } } },
    },
    '/authorize': {
      get: {
        summary: 'Authorize and issue code',
        parameters: [
          { name: 'response_type', in: 'query', required: true, schema: { type: 'string', enum: ['code'] } },
          { name: 'client_id', in: 'query', required: true, schema: { type: 'string' } },
          { name: 'redirect_uri', in: 'query', required: true, schema: { type: 'string', format: 'uri' } },
          { name: 'scope', in: 'query', required: false, schema: { type: 'string' } },
          { name: 'state', in: 'query', required: false, schema: { type: 'string' } },
          { name: 'code_challenge', in: 'query', required: false, schema: { type: 'string' } },
          {
            name: 'code_challenge_method',
            in: 'query',
            required: false,
            schema: { type: 'string', enum: ['S256', 'plain'] },
          },
        ],
        responses: {
          '302': { description: 'Redirect to app callback with code' },
          '400': { description: 'Bad request' },
        },
      },
    },
    '/token': {
      post: {
        summary: 'Exchange authorization code for access token',
        requestBody: {
          required: true,
          content: {
            'application/x-www-form-urlencoded': {
              schema: {
                type: 'object',
                required: ['grant_type', 'code', 'client_id', 'redirect_uri'],
                properties: {
                  grant_type: { type: 'string', enum: ['authorization_code'] },
                  code: { type: 'string' },
                  client_id: { type: 'string' },
                  client_secret: { type: 'string' },
                  redirect_uri: { type: 'string', format: 'uri' },
                  code_verifier: { type: 'string' },
                },
              },
            },
          },
        },
        responses: {
          '200': { description: 'Token response' },
          '400': { description: 'Bad request' },
          '401': { description: 'Unauthorized' },
        },
      },
    },
    '/userinfo': {
      get: {
        summary: 'Fetch Nexus-Schokr user profile',
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'User profile' }, '401': { description: 'Unauthorized' } },
      },
    },
    '/openapi.json': { get: { summary: 'OpenAPI doc', responses: { '200': { description: 'OK' } } } },
    '/docs': { get: { summary: 'Integration docs', responses: { '200': { description: 'Markdown' } } } },
  },
};

function getNexusSchokrSettings(cfg: AppEnv['Variables']['config']): NexusSchokrOAuthSettings | undefined {
  // The altare entry in config.yml does not follow the generic OAuthProviderConfig shape.
  return cfg?.oauth?.altare;
}

function getClients(cfg: AppEnv['Variables']['config']): NexusSchokrOAuthClient[] {
  const arr = getNexusSchokrSettings(cfg)?.clients;
  if (!Array.isArray(arr)) return [];
  return arr
    .map((raw): NexusSchokrOAuthClient => ({
      clientId: String(raw?.clientId || '').trim(),
      clientSecret: raw?.clientSecret ? String(raw.clientSecret) : undefined,
      redirectUris: Array.isArray(raw?.redirectUris) ? raw.redirectUris.map((u) => String(u)).filter(Boolean) : [],
      name: raw?.name ? String(raw.name) : undefined,
    }))
    .filter((c) => c.clientId && c.redirectUris.length > 0);
}

function getTokenFromRequest(c: Context<AppEnv>): string | null {
  const auth = c.req.header('authorization') || '';
  if (auth.startsWith('Bearer ')) return auth.slice(7);
  return readSessionCookie(c);
}

function buildBaseOrigin(c: Context<AppEnv>): string {
  const proto = c.req.header('x-forwarded-proto') || 'https';
  const host = c.req.header('x-forwarded-host') || c.req.header('host') || 'api.altare.sh';
  return `${proto}://${host}`;
}

function appendQuery(redirectUri: string, query: Record<string, string>) {
  const u = new URL(redirectUri);
  for (const [k, v] of Object.entries(query)) {
    if (v) u.searchParams.set(k, v);
  }
  return u.toString();
}

router.get('/.well-known/openid-configuration', (c) => {
  const base = `${buildBaseOrigin(c)}/api/auth/altare`;
  return c.json({
    issuer: buildBaseOrigin(c),
    authorization_endpoint: `${base}/authorize`,
    token_endpoint: `${base}/token`,
    userinfo_endpoint: `${base}/userinfo`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code'],
    subject_types_supported: ['public'],
    token_endpoint_auth_methods_supported: ['client_secret_post', 'none'],
    scopes_supported: ['openid', 'profile', 'email'],
    code_challenge_methods_supported: ['S256', 'plain'],
  });
});

router.get('/openapi.json', (c) => c.json(OPENAPI_DOC));

router.get('/docs', (c) => {
  c.header('content-type', 'text/markdown; charset=utf-8');
  return c.body(DOCS_MD);
});

router.get('/authorize', async (c) => {
  const cfg = c.get('config');
  const clients = getClients(cfg);
  if (getNexusSchokrSettings(cfg)?.enabled === false) return c.json({ error: 'Nexus-Schokr OAuth disabled' }, 400);
  if (!clients.length) return c.json({ error: 'No Nexus-Schokr OAuth clients configured' }, 503);

  const url = new URL(c.req.url);
  const responseType = String(url.searchParams.get('response_type') || '');
  const clientId = String(url.searchParams.get('client_id') || '');
  const redirectUri = String(url.searchParams.get('redirect_uri') || '');
  const state = String(url.searchParams.get('state') || '');
  const scope = String(url.searchParams.get('scope') || 'openid profile email');
  const codeChallenge = String(url.searchParams.get('code_challenge') || '') || null;
  const methodRaw = String(url.searchParams.get('code_challenge_method') || 'S256').toUpperCase();
  const codeChallengeMethod = methodRaw === 'PLAIN' ? 'plain' : 'S256';

  if (responseType !== 'code') return c.json({ error: 'response_type must be code' }, 400);
  if (!clientId || !redirectUri) return c.json({ error: 'client_id and redirect_uri are required' }, 400);

  const client = clients.find((x) => x.clientId === clientId);
  if (!client) return c.json({ error: 'Unknown client_id' }, 400);
  if (!client.redirectUris.includes(redirectUri))
    return c.json({ error: 'redirect_uri is not allowed for this client' }, 400);

  const sessions = c.get('sessions');
  const redis = c.get('redis');
  const token = getTokenFromRequest(c);
  const sess = token ? await sessions.verify(token) : null;

  if (!sess) {
    const loginReturn = `/api/auth/altare/authorize?${url.searchParams.toString()}`;
    return c.redirect(`/login?from=${encodeURIComponent(loginReturn)}`, 302);
  }

  const code = randomUUID().replace(/-/g, '');
  const payload: AuthCodeRecord = {
    userId: sess.userId,
    clientId,
    redirectUri,
    scope,
    codeChallenge,
    codeChallengeMethod: codeChallenge ? codeChallengeMethod : null,
    createdAt: Math.floor(Date.now() / 1000),
  };
  await redis.setJSON(redis.buildKey('oauth', 'altare', 'code', code), payload, 300);
  return c.redirect(appendQuery(redirectUri, { code, state }), 302);
});

router.post('/token', async (c) => {
  const cfg = c.get('config');
  const clients = getClients(cfg);
  if (getNexusSchokrSettings(cfg)?.enabled === false) return c.json({ error: 'Nexus-Schokr OAuth disabled' }, 400);

  const contentType = c.req.header('content-type') || '';
  const body = (
    contentType.includes('application/json')
      ? await c.req.json().catch(() => ({}))
      : await c.req.parseBody().catch(() => ({}))
  ) as TokenRequestBody;

  const grantType = String(body.grant_type || '');
  const code = String(body.code || '');
  const clientId = String(body.client_id || '');
  const clientSecret = String(body.client_secret || '');
  const redirectUri = String(body.redirect_uri || '');
  const codeVerifier = String(body.code_verifier || '');

  if (grantType !== 'authorization_code') return c.json({ error: 'unsupported_grant_type' }, 400);
  if (!code || !clientId || !redirectUri) return c.json({ error: 'invalid_request' }, 400);

  const client = clients.find((x) => x.clientId === clientId);
  if (!client) return c.json({ error: 'invalid_client' }, 401);
  if (client.clientSecret && client.clientSecret !== clientSecret) return c.json({ error: 'invalid_client' }, 401);
  if (!client.redirectUris.includes(redirectUri)) return c.json({ error: 'invalid_grant' }, 400);

  const redis = c.get('redis');
  const key = redis.buildKey('oauth', 'altare', 'code', code);
  const data = await redis.getJSON<AuthCodeRecord>(key);
  await redis.delete(key);
  if (!data) return c.json({ error: 'invalid_grant' }, 400);
  if (data.clientId !== clientId || data.redirectUri !== redirectUri) return c.json({ error: 'invalid_grant' }, 400);

  if (data.codeChallenge) {
    if (!codeVerifier) return c.json({ error: 'invalid_request' }, 400);
    const derived =
      data.codeChallengeMethod === 'plain'
        ? codeVerifier
        : createHash('sha256').update(codeVerifier).digest('base64url');
    if (derived !== data.codeChallenge) return c.json({ error: 'invalid_grant' }, 400);
  }

  const sessions = c.get('sessions');
  const session = await sessions.issue(data.userId);
  const ttl = Math.max(60, Number(cfg?.security?.sessionTtlSeconds || 60 * 60 * 24 * 7));

  return c.json({
    access_token: session.token,
    token_type: 'Bearer',
    expires_in: ttl,
    scope: data.scope,
  });
});

router.get('/userinfo', async (c) => {
  const token = getTokenFromRequest(c);
  if (!token) return c.json({ error: 'Unauthorized' }, 401);

  const sessions = c.get('sessions');
  const { client } = c.get('db');
  const sess = await sessions.verify(token);
  if (!sess) return c.json({ error: 'Unauthorized' }, 401);

  const [user] = (await client`
    SELECT id, email, username, avatarUrl
    FROM users
    WHERE id = ${sess.userId}
    LIMIT 1
  `) as [UserInfoRow?];
  if (!user) return c.json({ error: 'Unauthorized' }, 401);

  return c.json({
    sub: user.id,
    email: user.email || null,
    preferred_username: user.username || null,
    name: user.username || user.email || null,
    avatar_url: user.avatarUrl || null,
  });
});

export default router;
