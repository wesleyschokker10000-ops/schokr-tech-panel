import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { formatCredits, formatWholeCredits } from '../format';
import { cn } from '../cn';
import { getGravatarUrl } from '../gravatar';
import { cookies } from '../cookies';

describe('formatCredits', () => {
  it('formats cents with two decimal places', () => {
    expect(formatCredits(12345)).toBe('123.45');
  });

  it('trims a trailing ".00"', () => {
    expect(formatCredits(12300)).toBe('123');
  });

  it('trims a single trailing zero after the first decimal', () => {
    expect(formatCredits(12340)).toBe('123.4');
  });

  it('formats zero as "0"', () => {
    expect(formatCredits(0)).toBe('0');
  });

  it('formats sub-credit amounts', () => {
    expect(formatCredits(5)).toBe('0.05');
    expect(formatCredits(50)).toBe('0.5');
  });

  it('formats negative amounts with a leading minus', () => {
    expect(formatCredits(-12345)).toBe('-123.45');
    expect(formatCredits(-12300)).toBe('-123');
    expect(formatCredits(-50)).toBe('-0.5');
  });

  it('appends the credits suffix when requested', () => {
    expect(formatCredits(150, { suffix: true })).toBe('1.5 credits');
    expect(formatCredits(0, { suffix: true })).toBe('0 credits');
  });

  it('places the sign before the number with the suffix', () => {
    expect(formatCredits(-150, { suffix: true })).toBe('-1.5 credits');
  });

  it('omits the suffix when opts.suffix is false', () => {
    expect(formatCredits(150, { suffix: false })).toBe('1.5');
  });

  it('rounds fractional cents to two decimal places of credits', () => {
    expect(formatCredits(123.456)).toBe('1.23');
    expect(formatCredits(123.456789)).toBe('1.23');
  });

  // Documents current behavior: tiny negative fractions collapse to "-0".
  it('renders tiny negative fractional cents as "-0"', () => {
    expect(formatCredits(-0.4)).toBe('-0');
  });
});

describe('formatWholeCredits', () => {
  it('floors to whole credits', () => {
    expect(formatWholeCredits(250)).toBe('2 credits');
    expect(formatWholeCredits(299)).toBe('2 credits');
  });

  it('formats zero', () => {
    expect(formatWholeCredits(0)).toBe('0 credits');
  });

  it('floors sub-credit amounts to zero', () => {
    expect(formatWholeCredits(99)).toBe('0 credits');
  });

  it('floors negative amounts toward negative infinity', () => {
    // Math.floor(-1.5) === -2 — documents current behavior
    expect(formatWholeCredits(-150)).toBe('-2 credits');
    expect(formatWholeCredits(-100)).toBe('-1 credits');
  });

  it('coerces NaN to zero', () => {
    expect(formatWholeCredits(Number.NaN)).toBe('0 credits');
  });

  it('always uses the plural suffix, even for exactly one credit', () => {
    expect(formatWholeCredits(100)).toBe('1 credits');
  });
});

describe('cn', () => {
  it('joins class names with a single space', () => {
    expect(cn('a', 'b', 'c')).toBe('a b c');
  });

  it('filters out falsy values', () => {
    expect(cn('a', undefined, null, false, 'b')).toBe('a b');
  });

  it('filters out empty strings', () => {
    expect(cn('a', '', 'b')).toBe('a b');
  });

  it('returns an empty string when given no arguments', () => {
    expect(cn()).toBe('');
  });

  it('returns an empty string when all values are falsy', () => {
    expect(cn(undefined, null, false)).toBe('');
  });
});

describe('getGravatarUrl', () => {
  beforeAll(async () => {
    // jsdom does not always expose crypto.subtle; backfill from Node's webcrypto.
    if (!globalThis.crypto?.subtle) {
      const { webcrypto } = await import('node:crypto');
      Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
    }
  });

  it('returns null for null, undefined, or empty email', async () => {
    await expect(getGravatarUrl(null)).resolves.toBeNull();
    await expect(getGravatarUrl(undefined)).resolves.toBeNull();
    await expect(getGravatarUrl('')).resolves.toBeNull();
  });

  it('builds a gravatar URL from the SHA-256 hash of the email', async () => {
    // SHA-256("test@example.com")
    const expectedHash = '973dfe463ec85785f5f95af5ba3906eedb2d931c24e69824a89ea65dba4e813b';
    await expect(getGravatarUrl('test@example.com')).resolves.toBe(
      `https://www.gravatar.com/avatar/${expectedHash}?s=80&d=identicon`,
    );
  });

  it('uses the provided size parameter', async () => {
    const url = await getGravatarUrl('test@example.com', 256);
    expect(url).toContain('?s=256&d=identicon');
  });

  it('produces a stable hash for repeated calls', async () => {
    const first = await getGravatarUrl('someone@example.org');
    const second = await getGravatarUrl('someone@example.org');
    expect(first).toBe(second);
  });

  it('normalizes email by trimming and lowercasing before hashing', async () => {
    const normalized = await getGravatarUrl('test@example.com');
    const messy = await getGravatarUrl('  TEST@Example.COM  ');
    expect(messy).toBe(normalized);
  });

  it('produces different hashes for different emails', async () => {
    const a = await getGravatarUrl('a@example.com');
    const b = await getGravatarUrl('b@example.com');
    expect(a).not.toBe(b);
  });
});

describe('cookies', () => {
  const clearAllCookies = () => {
    for (const part of document.cookie.split(';')) {
      const name = part.split('=')[0]?.trim();
      if (name) {
        document.cookie = `${name}=;expires=Thu, 01 Jan 1970 00:00:00 GMT;path=/`;
      }
    }
  };

  beforeEach(() => {
    clearAllCookies();
  });

  it('returns null for a cookie that does not exist', () => {
    expect(cookies.get('missing')).toBeNull();
  });

  it('round-trips a simple set/get', () => {
    cookies.set('token', 'abc123');
    expect(cookies.get('token')).toBe('abc123');
  });

  it('URI-encodes and decodes special characters', () => {
    const value = 'a b;c=d&e%f';
    cookies.set('special', value);
    expect(cookies.get('special')).toBe(value);
  });

  it('reads the right cookie when multiple cookies are set', () => {
    cookies.set('first', 'one');
    cookies.set('second', 'two');
    cookies.set('third', 'three');
    expect(cookies.get('first')).toBe('one');
    expect(cookies.get('second')).toBe('two');
    expect(cookies.get('third')).toBe('three');
  });

  it('does not match a cookie whose name merely ends with the requested name', () => {
    cookies.set('mytoken', 'nope');
    expect(cookies.get('token')).toBeNull();
  });

  it('overwrites an existing cookie with the same name', () => {
    cookies.set('dup', 'old');
    cookies.set('dup', 'new');
    expect(cookies.get('dup')).toBe('new');
  });

  it('remove makes the cookie unreadable', () => {
    cookies.set('gone', 'soon');
    expect(cookies.get('gone')).toBe('soon');
    cookies.remove('gone');
    expect(cookies.get('gone')).toBeNull();
  });

  it('a cookie set with negative days (already expired) is not readable', () => {
    cookies.set('expired', 'value', -1);
    expect(cookies.get('expired')).toBeNull();
  });

  // Documents current behavior: an empty-string value is indistinguishable from no cookie.
  it('returns null for a cookie stored with an empty-string value', () => {
    cookies.set('empty', '');
    expect(cookies.get('empty')).toBeNull();
  });
});
