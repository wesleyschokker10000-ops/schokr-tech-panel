import type { OAuthProvider, OAuthProfile } from './types';
import type { ServerConfig } from '../../../types/index';

/** Discord POST /oauth2/token response (subset we use). */
export interface DiscordTokenResponse {
  access_token: string;
  token_type?: string;
  expires_in?: number;
  refresh_token?: string;
  scope?: string;
}

/** Discord GET /users/@me response (subset we use). */
export interface DiscordUserResponse {
  id: string;
  username?: string | null;
  global_name?: string | null;
  email?: string | null;
  avatar?: string | null;
}

export function createDiscordProvider(cfg: ServerConfig): OAuthProvider | null {
  const disc = cfg.oauth?.discord;
  if (!disc?.enabled) return null;

  const base = 'https://discord.com/api';
  const name = 'discord';
  const clientId = disc.clientId;
  const clientSecret = disc.clientSecret;
  const redirectUri = disc.redirectUri;
  const scopes = disc.scopes?.length ? disc.scopes : ['identify', 'email'];

  function getAuthorizationUrl(state: string, redirectUriOverride?: string): string {
    const url = new URL(base + '/oauth2/authorize');
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('client_id', clientId);
    url.searchParams.set('scope', scopes.join(' '));
    url.searchParams.set('state', state);
    url.searchParams.set('redirect_uri', redirectUriOverride || redirectUri);
    url.searchParams.set('prompt', 'consent');
    return url.toString();
  }

  async function exchangeCode(
    code: string,
    redirectUriOverride?: string,
  ): Promise<{ accessToken: string; expiresIn?: number }> {
    const body = new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUriOverride || redirectUri,
    });
    const res = await fetch(base + '/oauth2/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });
    if (!res.ok) throw new Error('Discord token exchange failed');
    const json = (await res.json()) as DiscordTokenResponse;
    return { accessToken: json.access_token, expiresIn: json.expires_in };
  }

  async function fetchProfile(accessToken: string): Promise<OAuthProfile> {
    const res = await fetch(base + '/users/@me', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) throw new Error('Discord profile fetch failed');
    const u = (await res.json()) as DiscordUserResponse;
    const email = u.email ?? null;
    const username = u.global_name || u.username || null;
    let avatarUrl: string | null = null;
    if (u.avatar) {
      const isGif = typeof u.avatar === 'string' && u.avatar.startsWith('a_');
      avatarUrl = `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.${isGif ? 'gif' : 'png'}?size=128`;
    } else if (u.id) {
      // Fallback default avatar (embed avatars 0-4). Use mod 5 for stable selection.
      const fallbackIndex = Number(BigInt(u.id) % BigInt(5));
      avatarUrl = `https://cdn.discordapp.com/embed/avatars/${fallbackIndex}.png?size=128`;
    }
    return { id: String(u.id), email, username, avatarUrl };
  }

  return { name, getAuthorizationUrl, exchangeCode, fetchProfile };
}
