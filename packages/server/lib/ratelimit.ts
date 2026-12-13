import type { RedisClient } from './redis';

export interface RateLimitOptions {
  limit: number; // max requests
  windowSeconds: number; // per window
  disabled?: boolean; // config.security.disableRateLimits — e.g. tests, trusted private deployments
}

export function createRateLimiter(redis: RedisClient, keyPrefix: string, opts: RateLimitOptions) {
  const { limit, windowSeconds } = opts;
  return async function check(key: string): Promise<{ allowed: boolean; remaining: number; resetSeconds: number }> {
    if (opts.disabled) return { allowed: true, remaining: limit, resetSeconds: windowSeconds };
    const nowSec = Math.floor(Date.now() / 1000);
    const bucket = String(Math.floor(nowSec / windowSeconds));
    const windowKey = redis.buildKey('rl', keyPrefix, key, bucket);

    let current: number | null = null;
    try {
      if (!redis.raw.incr || !redis.raw.expire) throw new Error('Atomic rate-limit storage is unavailable');
      current = await redis.raw.incr(windowKey);
      if (current === 1) await redis.raw.expire(windowKey, windowSeconds);
    } catch (e) {
      // Authentication and checkout limits must remain enforced during a storage outage.
      console.warn('[RateLimit] Storage unavailable; request denied:', (e as Error)?.message);
      return { allowed: false, remaining: 0, resetSeconds: windowSeconds };
    }

    const safeCurrent = current ?? 0;
    const remaining = Math.max(0, limit - safeCurrent);
    return { allowed: safeCurrent <= limit, remaining, resetSeconds: windowSeconds - (nowSec % windowSeconds) };
  };
}
