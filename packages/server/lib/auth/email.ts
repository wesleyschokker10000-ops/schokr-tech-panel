/**
 * Email canonicalization for Sybil / duplicate-account prevention.
 *
 * Many providers treat `user+tag@domain` as an alias of `user@domain`, and
 * Gmail additionally ignores dots in the local part. Account farmers abuse this
 * to register many "unique" emails that all deliver to one inbox (e.g.
 * `name+a@gmail.com`, `name+b@gmail.com`, `n.a.m.e@gmail.com`). We collapse
 * those to a single canonical key so the registration uniqueness check treats
 * them as the same account.
 */

// Providers that treat `+tag` as an alias of the base local-part.
const PLUS_ALIAS_DOMAINS = new Set([
  'gmail.com',
  'googlemail.com',
  'outlook.com',
  'hotmail.com',
  'live.com',
  'msn.com',
  'yahoo.com',
  'ymail.com',
  'proton.me',
  'protonmail.com',
  'pm.me',
  'icloud.com',
  'me.com',
  'fastmail.com',
]);

// Gmail also ignores dots in the local-part.
const GMAIL_DOMAINS = new Set(['gmail.com', 'googlemail.com']);

// Known disposable / throwaway domains (starter list; extend as needed).
const DISPOSABLE_DOMAINS = new Set([
  'mailinator.com',
  'guerrillamail.com',
  '10minutemail.com',
  'tempmail.com',
  'temp-mail.org',
  'yopmail.com',
  'trashmail.com',
  'sharklasers.com',
  'getnada.com',
  'dispostable.com',
  'maildrop.cc',
  'throwawaymail.com',
  'fakeinbox.com',
  'mohmal.com',
  'emailondeck.com',
  'web-library.net',
  'pp.ua',
]);

/**
 * Return a canonical key for an email address. Two addresses that deliver to
 * the same real inbox produce the same key.
 */
export function canonicalizeEmail(raw: string): string {
  const email = String(raw || '')
    .trim()
    .toLowerCase();
  const at = email.lastIndexOf('@');
  if (at <= 0) return email;
  let local = email.slice(0, at);
  let domain = email.slice(at + 1);

  if (GMAIL_DOMAINS.has(domain)) domain = 'gmail.com';
  if (PLUS_ALIAS_DOMAINS.has(domain)) {
    const plus = local.indexOf('+');
    if (plus >= 0) local = local.slice(0, plus);
  }
  if (domain === 'gmail.com') local = local.replace(/\./g, '');

  return `${local}@${domain}`;
}

/**
 * True when the email's domain is a known disposable/throwaway provider
 * (matches the domain itself or any subdomain of it).
 */
export function isDisposableEmailDomain(email: string): boolean {
  const at = String(email || '').lastIndexOf('@');
  if (at < 0) return false;
  const domain = email.slice(at + 1).toLowerCase();
  for (const d of DISPOSABLE_DOMAINS) {
    if (domain === d || domain.endsWith('.' + d)) return true;
  }
  return false;
}
