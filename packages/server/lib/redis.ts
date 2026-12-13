import { RedisClient as BunRedisClient } from 'bun';
import type { ServerConfig } from '../../types/index';

/**
 * Structural surface shared by the native Bun adapter and the development store.
 */
export interface RedisRawClient {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, options?: { EX?: number; ex?: number }): Promise<unknown>;
  setex?(key: string, ttl: number, value: string): Promise<unknown>;
  setEx?(key: string, ttl: number, value: string): Promise<unknown>;
  del(key: string): Promise<number>;
  incr?(key: string): Promise<number>;
  expire?(key: string, seconds: number): Promise<unknown>;
}

export interface RedisClient {
  raw: RedisRawClient;
  buildKey: (...parts: string[]) => string;
  get(key: string): Promise<string | null>;
  set(key: string, value: string, options?: { ex?: number }): Promise<'OK' | null>;
  getJSON<T = unknown>(key: string): Promise<T | null>;
  setJSON(key: string, value: unknown, ttlSeconds?: number): Promise<'OK' | null>;
  delete(key: string): Promise<number>;
  close?: () => void | Promise<void>;
}

export async function createRedis(cfg: ServerConfig): Promise<RedisClient> {
  const prefix = cfg.redis.namespace ? cfg.redis.namespace + ':' : '';
  const buildKey = (...parts: string[]) => prefix + parts.join(':');

  let raw: RedisRawClient;
  const fallback = cfg.redis.allowInMemoryFallback === true;
  const connection = new BunRedisClient(cfg.redis.url, {
    connectionTimeout: 2_000,
    autoReconnect: !fallback,
    maxRetries: fallback ? 0 : 3,
  });
  let closed = false;
  let shutdown = () => {
    if (!closed) {
      closed = true;
      connection.close();
    }
  };
  try {
    await connection.connect();
    raw = {
      get: (key) => connection.get(key),
      set: (key, value, options) => {
        const ttl = options?.EX ?? options?.ex;
        return ttl === undefined ? connection.set(key, value) : connection.setex(key, ttl, value);
      },
      setex: (key, ttl, value) => connection.setex(key, ttl, value),
      del: (key) => connection.del(key),
      incr: (key) => connection.incr(key),
      expire: (key, seconds) => connection.expire(key, seconds),
    };
  } catch (error) {
    shutdown();
    if (!cfg.redis.allowInMemoryFallback) throw error;
    const store = new Map<string, { value: string; expires?: number }>();
    shutdown = () => {
      store.clear();
    };
    raw = {
      async get(key: string) {
        const entry = store.get(key);
        if (!entry) return null;
        if (entry.expires && entry.expires <= Date.now()) {
          store.delete(key);
          return null;
        }
        return entry.value;
      },
      async set(key: string, value: string, opts?: { EX?: number; ex?: number }) {
        const ttl = opts?.EX ?? opts?.ex;
        const exp = ttl ? Date.now() + ttl * 1000 : undefined;
        store.set(key, { value, expires: exp });
        return 'OK';
      },
      async setEx(key: string, ttl: number, value: string) {
        store.set(key, { value, expires: Date.now() + ttl * 1000 });
        return 'OK';
      },
      async setex(key: string, ttl: number, value: string) {
        store.set(key, { value, expires: Date.now() + ttl * 1000 });
        return 'OK';
      },
      async incr(key: string) {
        const entry = store.get(key);
        const live = entry && (!entry.expires || entry.expires > Date.now()) ? entry : undefined;
        const value = Number(live?.value ?? 0) + 1;
        if (!Number.isSafeInteger(value)) throw new Error('Counter is not an integer');
        // No await between read and write: concurrent in-process requests cannot lose increments.
        store.set(key, { value: String(value), expires: live?.expires });
        return value;
      },
      async expire(key: string, seconds: number) {
        const entry = store.get(key);
        if (!entry) return 0;
        entry.expires = Date.now() + seconds * 1000;
        return 1;
      },
      async del(key: string) {
        return store.delete(key) ? 1 : 0;
      },
    };
    console.warn('[Redis] Falling back to in-memory store (dev only).');
  }

  // All branches above either assigned a client or threw.
  const backend: RedisRawClient = raw;

  async function setWithTtl(key: string, value: string, ttlSeconds: number): Promise<'OK' | null> {
    if (typeof backend.setex === 'function') {
      return (await backend.setex(key, ttlSeconds, value)) as 'OK' | null;
    }
    if (typeof backend.setEx === 'function') {
      await backend.setEx(key, ttlSeconds, value);
      return 'OK';
    }
    // Structural adapters may provide expiration on SET instead.
    return (await backend.set(key, value, { EX: ttlSeconds })) as 'OK' | null;
  }

  async function getJSON<T = unknown>(key: string): Promise<T | null> {
    const val = await backend.get(key);
    if (val == null) return null;
    try {
      return JSON.parse(val) as T;
    } catch {
      return null;
    }
  }

  async function setJSON(key: string, value: unknown, ttlSeconds?: number): Promise<'OK' | null> {
    const payload = JSON.stringify(value);
    if (ttlSeconds && ttlSeconds > 0) {
      return setWithTtl(key, payload, ttlSeconds);
    }
    return (await backend.set(key, payload)) as 'OK' | null;
  }

  async function deleteKey(key: string): Promise<number> {
    return await backend.del(key);
  }

  async function get(key: string): Promise<string | null> {
    return await backend.get(key);
  }

  async function set(key: string, value: string, options?: { ex?: number }): Promise<'OK' | null> {
    if (options?.ex) {
      return setWithTtl(key, value, options.ex);
    }
    return (await backend.set(key, value)) as 'OK' | null;
  }

  return { raw: backend, buildKey, get, set, getJSON, setJSON, delete: deleteKey, close: () => shutdown() };
}
