import type { Context } from 'hono';
import type { AppEnv } from './hono-env';

/**
 * Enforce Discord-link requirement for feature access.
 * - Only active when oauth.discord.enabled is true.
 * - Admins are exempt to avoid lockout for support tasks.
 */
export async function canUseProtectedFeatures(c: Context<AppEnv>, userId: string): Promise<boolean> {
  const cfg = c.get('config');
  const enforce = cfg.oauth?.discord?.enabled === true;
  if (!enforce) return true;

  const { client } = c.get('db');
  // isAdmin is a schema boolean: 0/1 number on sqlite, boolean on other adapters.
  const [user] = (await client`SELECT discordId, isAdmin FROM users WHERE id = ${userId} LIMIT 1`) as [
    { discordId: string | null; isAdmin: number | boolean }?,
  ];
  if (!user) return false;
  if (user.isAdmin) return true;
  return Boolean(user.discordId);
}
