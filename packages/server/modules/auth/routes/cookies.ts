import type { Context } from 'hono';
import type { AppEnv } from '../../../lib/hono-env';
import { productConfig } from '../../../lib/product';

function cookieDomainForHost(c: Context<AppEnv>): string | null {
  const host = String(c.req.header('host') || '')
    .split(':')[0]
    .trim()
    .toLowerCase();
  if (!host) return null;
  const domain = productConfig(c.get('config')).branding.domain?.toLowerCase().replace(/^\./, '');
  if (!domain) return null;
  return host === domain || host.endsWith(`.${domain}`) ? `.${domain}` : null;
}

export function setSessionCookie(c: Context<AppEnv>, token: string) {
  const cfg = c.get('config');
  const ttl = Math.max(60, Number(cfg.security?.sessionTtlSeconds || 60 * 60 * 24 * 7));
  const domain = cookieDomainForHost(c);
  const secure = true;
  const parts = [
    `ph_session=${encodeURIComponent(token)}`,
    'Path=/',
    `Max-Age=${ttl}`,
    'HttpOnly',
    secure ? 'Secure' : '',
    'SameSite=Lax',
    domain ? `Domain=${domain}` : '',
  ].filter(Boolean);
  c.header('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(c: Context<AppEnv>) {
  const domain = cookieDomainForHost(c);
  const parts = [
    'ph_session=',
    'Path=/',
    'Max-Age=0',
    'HttpOnly',
    'Secure',
    'SameSite=Lax',
    domain ? `Domain=${domain}` : '',
  ].filter(Boolean);
  c.header('Set-Cookie', parts.join('; '));
}

export function readSessionCookie(c: Context<AppEnv>): string | null {
  const raw = c.req.header('cookie') || '';
  if (!raw) return null;
  const chunks = raw.split(';');
  for (const chunk of chunks) {
    const [k, ...rest] = chunk.trim().split('=');
    if (k === 'ph_session') {
      return decodeURIComponent(rest.join('=') || '');
    }
  }
  return null;
}
