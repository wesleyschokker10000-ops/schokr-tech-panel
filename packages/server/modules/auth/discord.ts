import { Hono } from 'hono';
import type { Context } from 'hono';
import type { AppEnv } from '../../lib/hono-env';
import { randomUUID } from 'node:crypto';
import { requireAuth } from '../../lib/auth/auth';
import { finalizePendingReferral } from '../../lib/auth/registration';

const router = new Hono<AppEnv>();

/** OAuth state payload stored in redis by GET /link and consumed by GET /callback. */
type OAuthStateRecord = {
  provider: 'discord';
  mode: 'link';
  userId: string;
  redirect?: string;
  providerRedirectUri?: string;
  createdAt: number;
};

// Login disabled per requirements
router.get('/login', async (c: Context<AppEnv>) => {
  return c.json(
    { error: 'Discord login is disabled. Please use email/password and link your Discord account in settings.' },
    403,
  );
});

// Begin link flow for current user
router.get('/link', async (c: Context<AppEnv>) => {
  const redis = c.get('redis');
  const providers = c.get('oauthProviders');
  const cfg = c.get('config');
  const discord = providers.discord;
  if (!discord) return c.json({ error: 'Discord OAuth disabled' }, 400);

  const sess = await requireAuth(c);
  if (!sess) return c.json({ error: 'Unauthorized' }, 401);

  const state = randomUUID();
  const key = redis.buildKey('oauth', 'state', state);
  const urlObj = new URL(c.req.url);
  const redirect = urlObj.searchParams.get('redirect') || undefined;
  // Use configured redirectUri instead of building from request origin
  const providerRedirectUri = cfg.oauth?.discord?.redirectUri || `${urlObj.origin}/api/auth/discord/callback`;

  await redis.setJSON(
    key,
    {
      provider: 'discord',
      mode: 'link',
      userId: sess.userId,
      redirect,
      providerRedirectUri,
      createdAt: Date.now() / 1000,
    },
    600,
  );

  const url = discord.getAuthorizationUrl(state, providerRedirectUri);
  return c.json({ url });
});

router.get('/callback', async (c: Context<AppEnv>) => {
  const { client } = c.get('db');
  const cfg = c.get('config');
  const redis = c.get('redis');
  const providers = c.get('oauthProviders');
  const discord = providers.discord;

  if (!discord) return c.json({ error: 'Discord OAuth disabled' }, 400);

  const url = new URL(c.req.url);
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');

  if (!code || !state) return c.json({ error: 'Invalid callback' }, 400);

  const key = redis.buildKey('oauth', 'state', state);
  const exists = await redis.getJSON<OAuthStateRecord>(key);

  if (!exists) return c.json({ error: 'Invalid state' }, 400);
  await redis.delete(key);

  try {
    const { accessToken } = await discord.exchangeCode(code, exists.providerRedirectUri);
    const profile = await discord.fetchProfile(accessToken);

    if (exists?.mode === 'link' && exists?.userId) {
      // Try to add user to Discord guild automatically.
      // Failure here must not block account linking.
      const botToken = cfg.discord?.botToken;
      const guildId = cfg.discord?.guildId;

      if (botToken && guildId) {
        try {
          const checkRes = await fetch(`https://discord.com/api/guilds/${guildId}/members/${profile.id}`, {
            headers: {
              Authorization: `Bot ${botToken}`,
            },
          });

          // 404 means they are not in the server. Any other failed lookup still tries the join.
          if (checkRes.status !== 200) {
            const addRes = await fetch(`https://discord.com/api/guilds/${guildId}/members/${profile.id}`, {
              method: 'PUT',
              headers: {
                Authorization: `Bot ${botToken}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                access_token: accessToken,
              }),
            });

            if (!addRes.ok) {
              const errorText = await addRes.text();
              console.warn('Discord Guild Add Failed (continuing link):', errorText);
            }
          } else if (!checkRes.ok) {
            console.warn('Discord Guild Check Failed (continuing link):', await checkRes.text());
          }
          // If checkRes.ok, user is already a member - continue
        } catch (e) {
          console.warn('Discord Guild Operation Error (continuing link):', e);
        }
      }

      // A Discord identity cannot be reused across accounts. Moving it would
      // let newly registered accounts repeatedly claim signup rewards.
      const now = new Date().toISOString();
      const [linkedElsewhere] =
        await client`SELECT id FROM users WHERE discordId = ${profile.id} AND id <> ${exists.userId} LIMIT 1`;
      if (linkedElsewhere) return c.json({ error: 'This Discord account is already linked to another account.' }, 409);

      await client`UPDATE users SET discordId = ${profile.id}, avatarUrl = ${profile.avatarUrl || null}, updatedAt = ${now} WHERE id = ${exists.userId}`;
      try {
        await finalizePendingReferral(c, exists.userId);
      } catch (e) {
        console.error('[Auth] Pending referral award error:', e);
      }

      const landing = exists.providerRedirectUri
        ? new URL(exists.providerRedirectUri).origin
        : new URL(c.req.url).origin;
      return c.redirect(`${landing}/account?discord_linked=true`, 302);
    } else {
      // Login flow disabled
      return c.json({ error: 'Login with Discord is disabled.' }, 403);
    }
  } catch (err) {
    console.error('Discord OAuth error:', err);
    return c.json({ error: (err as Error).message || 'OAuth failed' }, 500);
  }
});

export default router;
