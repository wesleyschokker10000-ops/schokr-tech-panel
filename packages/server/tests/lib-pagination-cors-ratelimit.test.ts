import { describe, test, expect } from 'bun:test';
import { parsePageParams, buildPageMeta } from '../lib/pagination';
import { makeOriginResolver } from '../lib/cors';
import { createRateLimiter } from '../lib/ratelimit';
import type { RedisClient, RedisRawClient } from '../lib/redis';

// ---------------------------------------------------------------------------
// lib/pagination — parsePageParams
// ---------------------------------------------------------------------------

describe('parsePageParams', () => {
  test('defaults to page 1 / pageSize 20 for empty URLSearchParams', () => {
    expect(parsePageParams(new URLSearchParams())).toEqual({ page: 1, pageSize: 20 });
  });

  test('defaults to page 1 / pageSize 20 for empty record', () => {
    expect(parsePageParams({})).toEqual({ page: 1, pageSize: 20 });
  });

  test('parses valid values from URLSearchParams', () => {
    expect(parsePageParams(new URLSearchParams('page=3&pageSize=50'))).toEqual({ page: 3, pageSize: 50 });
  });

  test('parses valid string values from a record', () => {
    expect(parsePageParams({ page: '2', pageSize: '10' })).toEqual({ page: 2, pageSize: 10 });
  });

  test('takes the first element of string[] record values', () => {
    expect(parsePageParams({ page: ['4', '9'], pageSize: ['30', '70'] })).toEqual({ page: 4, pageSize: 30 });
  });

  test('record values of undefined fall back to defaults', () => {
    expect(parsePageParams({ page: undefined, pageSize: undefined })).toEqual({ page: 1, pageSize: 20 });
  });

  test('non-numeric values fall back to defaults', () => {
    expect(parsePageParams(new URLSearchParams('page=abc&pageSize=xyz'))).toEqual({ page: 1, pageSize: 20 });
  });

  test('empty-string values fall back to defaults (URLSearchParams and record)', () => {
    expect(parsePageParams(new URLSearchParams('page=&pageSize='))).toEqual({ page: 1, pageSize: 20 });
    expect(parsePageParams({ page: '', pageSize: '' })).toEqual({ page: 1, pageSize: 20 });
  });

  test('negative values fall back to defaults', () => {
    expect(parsePageParams(new URLSearchParams('page=-5&pageSize=-1'))).toEqual({ page: 1, pageSize: 20 });
  });

  test('zero falls back to defaults (params are 1-based and positive)', () => {
    expect(parsePageParams(new URLSearchParams('page=0&pageSize=0'))).toEqual({ page: 1, pageSize: 20 });
  });

  test('fractional values are truncated toward zero', () => {
    expect(parsePageParams(new URLSearchParams('page=2.9&pageSize=10.7'))).toEqual({ page: 2, pageSize: 10 });
  });

  test('fractions below 1 truncate to 0 and fall back to defaults', () => {
    expect(parsePageParams(new URLSearchParams('page=0.5&pageSize=0.9'))).toEqual({ page: 1, pageSize: 20 });
  });

  test('Infinity is not finite and falls back to defaults', () => {
    expect(parsePageParams(new URLSearchParams('page=Infinity&pageSize=Infinity'))).toEqual({ page: 1, pageSize: 20 });
  });

  test('pageSize is clamped to 100', () => {
    expect(parsePageParams(new URLSearchParams('pageSize=250'))).toEqual({ page: 1, pageSize: 100 });
    expect(parsePageParams(new URLSearchParams('pageSize=101'))).toEqual({ page: 1, pageSize: 100 });
    expect(parsePageParams(new URLSearchParams('pageSize=100'))).toEqual({ page: 1, pageSize: 100 });
  });

  test('page itself is not clamped to 100', () => {
    expect(parsePageParams(new URLSearchParams('page=500'))).toEqual({ page: 500, pageSize: 20 });
  });
});

// ---------------------------------------------------------------------------
// lib/pagination — buildPageMeta
// ---------------------------------------------------------------------------

describe('buildPageMeta', () => {
  test('first page, partial fill: no prev, no next', () => {
    const meta = buildPageMeta(['a', 'b'], 1, 20);
    expect(meta.page).toBe(1);
    expect(meta.pageSize).toBe(20);
    expect(meta.prevPage).toBeNull();
    expect(meta.nextPage).toBeNull();
    expect(meta.total).toBeUndefined();
  });

  test('first page, exactly full: next page assumed, no prev', () => {
    const items = Array.from({ length: 20 }, (_, i) => i);
    const meta = buildPageMeta(items, 1, 20);
    expect(meta.prevPage).toBeNull();
    expect(meta.nextPage).toBe(2);
  });

  test('middle page, full: prev and next both set', () => {
    const items = Array.from({ length: 5 }, (_, i) => i);
    const meta = buildPageMeta(items, 3, 5);
    expect(meta.prevPage).toBe(2);
    expect(meta.nextPage).toBe(4);
  });

  test('later page, partial fill: prev set, next null', () => {
    const meta = buildPageMeta(['only'], 2, 20);
    expect(meta.prevPage).toBe(1);
    expect(meta.nextPage).toBeNull();
  });

  test('empty items on page 1: both edges null', () => {
    const meta = buildPageMeta([], 1, 20);
    expect(meta.prevPage).toBeNull();
    expect(meta.nextPage).toBeNull();
  });

  test('total is included when provided, including zero', () => {
    expect(buildPageMeta([], 1, 20, 0).total).toBe(0);
    expect(buildPageMeta(['x'], 1, 20, 41).total).toBe(41);
  });

  test('documented heuristic: a full page implies a next page even when total says otherwise', () => {
    // nextPage is derived purely from items.length === pageSize; with
    // total === 20, page 2 will be empty, but the heuristic still points at it.
    const items = Array.from({ length: 20 }, (_, i) => i);
    const meta = buildPageMeta(items, 1, 20, 20);
    expect(meta.nextPage).toBe(2);
  });
});

// ---------------------------------------------------------------------------
// lib/cors — makeOriginResolver
// ---------------------------------------------------------------------------

describe('makeOriginResolver', () => {
  test('configured origins: exact match echoes the origin back', () => {
    const resolve = makeOriginResolver({ origins: ['https://app.example.com', 'https://admin.example.com'] });
    expect(resolve('https://app.example.com')).toBe('https://app.example.com');
    expect(resolve('https://admin.example.com')).toBe('https://admin.example.com');
  });

  test('configured origins: non-matching origin is rejected', () => {
    const resolve = makeOriginResolver({ origins: ['https://app.example.com'] });
    expect(resolve('https://other.example.com')).toBe('');
    // Scheme and port are part of the origin — near-misses do not match.
    expect(resolve('http://app.example.com')).toBe('');
    expect(resolve('https://app.example.com:8443')).toBe('');
  });

  test('configured origins disable the altare.sh fallback', () => {
    const resolve = makeOriginResolver({ origins: ['https://app.example.com'] });
    expect(resolve('https://altare.sh')).toBe('');
    expect(resolve('https://console.altare.sh')).toBe('');
  });

  test('wildcard config returns * for any origin, even a missing one', () => {
    const resolve = makeOriginResolver({ origins: ['*'] });
    expect(resolve('https://anything.example.com')).toBe('*');
    expect(resolve(undefined)).toBe('*');
    expect(resolve('not a url')).toBe('*');
  });

  test('missing origin without wildcard resolves to empty', () => {
    expect(makeOriginResolver({ origins: [] })(undefined)).toBe('');
    expect(makeOriginResolver({ origins: ['https://app.example.com'] })(undefined)).toBe('');
  });

  test('empty config: altare.sh apex is allowed via fallback', () => {
    const resolve = makeOriginResolver({ origins: [] });
    expect(resolve('https://altare.sh')).toBe('https://altare.sh');
    // Scheme does not matter for the fallback — only the hostname.
    expect(resolve('http://altare.sh')).toBe('http://altare.sh');
  });

  test('empty config: altare.sh subdomains are allowed, with ports and mixed case', () => {
    const resolve = makeOriginResolver({ origins: [] });
    expect(resolve('https://console.altare.sh')).toBe('https://console.altare.sh');
    expect(resolve('https://deep.nested.altare.sh')).toBe('https://deep.nested.altare.sh');
    expect(resolve('https://app.altare.sh:8443')).toBe('https://app.altare.sh:8443');
    expect(resolve('https://CONSOLE.ALTARE.SH')).toBe('https://CONSOLE.ALTARE.SH');
  });

  test('empty config: evil-altare.sh lookalikes are rejected', () => {
    const resolve = makeOriginResolver({ origins: [] });
    expect(resolve('https://evil-altare.sh')).toBe('');
    expect(resolve('https://notaltare.sh')).toBe('');
    expect(resolve('https://altare.sh.evil.com')).toBe('');
    expect(resolve('https://altare.shop')).toBe('');
  });

  test('empty config: malformed origins are rejected, not thrown', () => {
    const resolve = makeOriginResolver({ origins: [] });
    expect(resolve('not a url')).toBe('');
    expect(resolve('null')).toBe('');
    expect(resolve('altare.sh')).toBe(''); // no scheme — not a parseable origin
    expect(resolve('')).toBe('');
  });
});

// ---------------------------------------------------------------------------
// lib/ratelimit — createRateLimiter
// ---------------------------------------------------------------------------

interface StubRedis {
  redis: RedisClient;
  incrCalls: string[];
  expireCalls: Array<{ key: string; seconds: number }>;
}

function makeStubRedis(opts?: { incrThrows?: boolean; withoutIncr?: boolean }): StubRedis {
  const store = new Map<string, string>();
  const incrCalls: string[] = [];
  const expireCalls: Array<{ key: string; seconds: number }> = [];
  const counts = new Map<string, number>();

  const raw: RedisRawClient = {
    async get(key: string) {
      return store.get(key) ?? null;
    },
    async set(key: string, value: string) {
      store.set(key, value);
      return 'OK';
    },
    async del(key: string) {
      return store.delete(key) ? 1 : 0;
    },
  };
  if (!opts?.withoutIncr) {
    raw.incr = async (key: string) => {
      if (opts?.incrThrows) throw new Error('redis is down');
      incrCalls.push(key);
      const next = (counts.get(key) ?? 0) + 1;
      counts.set(key, next);
      return next;
    };
    raw.expire = async (key: string, seconds: number) => {
      expireCalls.push({ key, seconds });
      return 1;
    };
  }

  const redis: RedisClient = {
    raw,
    buildKey: (...parts: string[]) => ['stub', ...parts].join(':'),
    async get(key: string) {
      return raw.get(key);
    },
    async set(key: string, value: string) {
      await raw.set(key, value);
      return 'OK';
    },
    async getJSON<T = unknown>(key: string): Promise<T | null> {
      const v = store.get(key);
      return v === undefined ? null : (JSON.parse(v) as T);
    },
    async setJSON(key: string, value: unknown) {
      store.set(key, JSON.stringify(value));
      return 'OK';
    },
    async delete(key: string) {
      return raw.del(key);
    },
  };

  return { redis, incrCalls, expireCalls };
}

// A huge window keeps every check in this test run inside one bucket.
const WINDOW = 1_000_000;

describe('createRateLimiter', () => {
  test('allows requests under the limit and counts remaining down', async () => {
    const { redis } = makeStubRedis();
    const check = createRateLimiter(redis, 'login', { limit: 3, windowSeconds: WINDOW });

    const first = await check('user-1');
    expect(first.allowed).toBe(true);
    expect(first.remaining).toBe(2);

    const second = await check('user-1');
    expect(second.allowed).toBe(true);
    expect(second.remaining).toBe(1);

    const third = await check('user-1');
    expect(third.allowed).toBe(true);
    expect(third.remaining).toBe(0);
  });

  test('denies requests over the limit with remaining 0', async () => {
    const { redis } = makeStubRedis();
    const check = createRateLimiter(redis, 'login', { limit: 2, windowSeconds: WINDOW });

    await check('user-1');
    await check('user-1');
    const over = await check('user-1');
    expect(over.allowed).toBe(false);
    expect(over.remaining).toBe(0);

    const wayOver = await check('user-1');
    expect(wayOver.allowed).toBe(false);
    expect(wayOver.remaining).toBe(0);
  });

  test('keys are independent: one identifier hitting the limit does not affect another', async () => {
    const { redis } = makeStubRedis();
    const check = createRateLimiter(redis, 'login', { limit: 1, windowSeconds: WINDOW });

    expect((await check('user-1')).allowed).toBe(true);
    expect((await check('user-1')).allowed).toBe(false);
    expect((await check('user-2')).allowed).toBe(true);
  });

  test('namespaces keys via buildKey with rl/prefix/key and sets expiry once per window', async () => {
    const { redis, incrCalls, expireCalls } = makeStubRedis();
    const check = createRateLimiter(redis, 'register', { limit: 5, windowSeconds: WINDOW });

    await check('1.2.3.4');
    await check('1.2.3.4');

    expect(incrCalls.length).toBe(2);
    expect(incrCalls[0]).toStartWith('stub:rl:register:1.2.3.4:');
    expect(incrCalls[1]).toBe(incrCalls[0]);

    // expire is only set when the counter is created (incr returned 1)
    expect(expireCalls.length).toBe(1);
    expect(expireCalls[0]).toEqual({ key: incrCalls[0], seconds: WINDOW });
  });

  test('resetSeconds is within (0, windowSeconds]', async () => {
    const { redis } = makeStubRedis();
    const check = createRateLimiter(redis, 'login', { limit: 3, windowSeconds: WINDOW });
    const res = await check('user-1');
    expect(res.resetSeconds).toBeGreaterThan(0);
    expect(res.resetSeconds).toBeLessThanOrEqual(WINDOW);
  });

  test('disabled limiter always allows and never touches redis', async () => {
    const { redis, incrCalls, expireCalls } = makeStubRedis();
    const check = createRateLimiter(redis, 'login', { limit: 1, windowSeconds: WINDOW, disabled: true });

    for (let i = 0; i < 5; i++) {
      const res = await check('user-1');
      expect(res).toEqual({ allowed: true, remaining: 1, resetSeconds: WINDOW });
    }
    expect(incrCalls.length).toBe(0);
    expect(expireCalls.length).toBe(0);
  });

  test('fails closed when redis throws', async () => {
    const { redis } = makeStubRedis({ incrThrows: true });
    const check = createRateLimiter(redis, 'login', { limit: 2, windowSeconds: WINDOW });

    for (let i = 0; i < 4; i++) {
      const res = await check('user-1');
      expect(res).toEqual({ allowed: false, remaining: 0, resetSeconds: WINDOW });
    }
  });

  test('rejects requests when atomic increments are unavailable', async () => {
    const { redis, incrCalls } = makeStubRedis({ withoutIncr: true });
    const check = createRateLimiter(redis, 'login', { limit: 2, windowSeconds: WINDOW });

    expect((await check('user-1')).allowed).toBe(false);
    expect((await check('user-1')).allowed).toBe(false);
    const over = await check('user-1');
    expect(over.allowed).toBe(false);
    expect(over.remaining).toBe(0);
    expect(incrCalls.length).toBe(0);
  });
});
