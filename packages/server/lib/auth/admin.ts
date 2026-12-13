import type { Context } from 'hono';
import type { AppEnv } from '../hono-env';
import type { PteroClient } from '../ptero';

// Local staff enrollment prevents an unverified registration using a panel admin's email
// from acquiring privileges. Pterodactyl must independently authorize the same identity.
const caches = new WeakMap<PteroClient, Map<string, { until: number; allowed: boolean }>>();
export async function hasAdminAccess(c: Context<AppEnv>, userId: string, fresh = false): Promise<boolean> {
  const { client } = c.get('db');
  const [user] = await client`SELECT email, isAdmin FROM users WHERE id = ${userId} LIMIT 1`;
  if (!user?.isAdmin) return false;
  const panel = c.get('ptero');
  let cache = caches.get(panel);
  if (!cache) {
    cache = new Map();
    caches.set(panel, cache);
  }
  const cached = cache.get(userId);
  if (!fresh && cached && cached.until > Date.now()) return cached.allowed;
  try {
    const links =
      await client`SELECT a.pteroUserId FROM tenant_ptero_accounts a JOIN tenants t ON t.id = a.tenantId WHERE t.ownerUserId = ${userId} LIMIT 50`;
    const personal = user.email ? await panel.findUserByEmail(String(user.email)) : null;
    let allowed = personal?.root_admin === true;
    for (const link of links) {
      if (allowed) break;
      const account = await panel.getUser(Number(link.pteroUserId));
      allowed = account.root_admin === true;
    }
    cache.set(userId, { until: Date.now() + 30_000, allowed });
    return allowed;
  } catch {
    cache.delete(userId);
    return false; // Never retain an affirmative grant when the panel cannot verify it.
  }
}
