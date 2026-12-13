import { describe, test, expect } from 'bun:test';
import type { ServerConfig } from '../../types/index';
import { createCryptoService } from '../lib/crypto';
import { createPasswordService } from '../lib/password';
import { createSessionService } from '../lib/session';
import { createRedis } from '../lib/redis';
import { createRateLimiter } from '../lib/ratelimit';

// ---------------------------------------------------------------------------
// Hermetic config factory. No config.yml, no network: redis points at an
// unreachable port (127.0.0.1:1 refuses instantly) so createRedis's documented
// allowInMemoryFallback path engages deterministically with a unique namespace.
// ---------------------------------------------------------------------------

let namespaceCounter = 0;
function uniqueNamespace(): string {
  namespaceCounter += 1;
  return `heliactyl:test:lib-crypto-session:${process.pid}-${Date.now().toString(36)}-${namespaceCounter}`;
}

function makeConfig(opts?: { sessionTtlSeconds?: number; allowInMemoryFallback?: boolean }): ServerConfig {
  return {
    app: { name: 'Lib Unit Test', version: '18.0.0' },
    server: { host: '127.0.0.1', port: 0 },
    security: {
      sessionTtlSeconds: opts?.sessionTtlSeconds ?? 3600,
      passwordHashing: { algorithm: 'bcrypt', bcryptRounds: 4 },
      encryptionKey: 'k'.repeat(32),
    },
    database: { url: 'sqlite://:memory:' },
    redis: {
      url: 'redis://127.0.0.1:1',
      namespace: uniqueNamespace(),
      allowInMemoryFallback: opts?.allowInMemoryFallback ?? true,
    },
  };
}

// ---------------------------------------------------------------------------
// lib/crypto — createCryptoService
// ---------------------------------------------------------------------------

describe('lib/crypto createCryptoService', () => {
  const KEY = 'a'.repeat(32);

  test('encrypt/decrypt roundtrip recovers the original plaintext', () => {
    const svc = createCryptoService(KEY);
    const samples = [
      'hello world',
      '', // empty plaintext is valid
      'unicode: ümläut — 日本語 🚀',
      JSON.stringify({ nested: { token: 'abc' }, n: 42 }),
      'x'.repeat(10_000), // larger than one block
    ];
    for (const plain of samples) {
      const payload = svc.encrypt(plain);
      expect(svc.decrypt(payload)).toBe(plain);
    }
  });

  test('payload is iv:tag:data, all base64', () => {
    const svc = createCryptoService(KEY);
    const payload = svc.encrypt('format check');
    const parts = payload.split(':');
    expect(parts.length).toBe(3);
    const [ivB64, tagB64, dataB64] = parts;
    expect(Buffer.from(ivB64, 'base64').length).toBe(12); // GCM IV
    expect(Buffer.from(tagB64, 'base64').length).toBe(16); // GCM auth tag
    expect(Buffer.from(dataB64, 'base64').length).toBeGreaterThan(0);
  });

  test('IVs are unique: encrypting the same plaintext twice differs', () => {
    const svc = createCryptoService(KEY);
    const a = svc.encrypt('same plaintext');
    const b = svc.encrypt('same plaintext');
    expect(a).not.toBe(b);
    // Specifically the IV segment must differ, not just the ciphertext
    expect(a.split(':')[0]).not.toBe(b.split(':')[0]);
    // ...and both still decrypt correctly
    expect(svc.decrypt(a)).toBe('same plaintext');
    expect(svc.decrypt(b)).toBe('same plaintext');
  });

  test('tampered ciphertext fails authentication (throws)', () => {
    const svc = createCryptoService(KEY);
    const payload = svc.encrypt('authenticate me');
    const [ivB64, tagB64, dataB64] = payload.split(':');
    const data = Buffer.from(dataB64, 'base64');
    data[0] = data[0] ^ 0xff; // flip bits in the first ciphertext byte
    const tampered = `${ivB64}:${tagB64}:${data.toString('base64')}`;
    expect(() => svc.decrypt(tampered)).toThrow();
  });

  test('tampered auth tag fails authentication (throws)', () => {
    const svc = createCryptoService(KEY);
    const payload = svc.encrypt('authenticate me too');
    const [ivB64, tagB64, dataB64] = payload.split(':');
    const tag = Buffer.from(tagB64, 'base64');
    tag[0] = tag[0] ^ 0xff;
    const tampered = `${ivB64}:${tag.toString('base64')}:${dataB64}`;
    expect(() => svc.decrypt(tampered)).toThrow();
  });

  test('decrypting with a different key throws', () => {
    const a = createCryptoService('a'.repeat(32));
    const b = createCryptoService('b'.repeat(32));
    const payload = a.encrypt('cross-key');
    expect(() => b.decrypt(payload)).toThrow();
  });

  test('malformed payload throws rather than returning garbage', () => {
    const svc = createCryptoService(KEY);
    expect(() => svc.decrypt('not-a-valid-payload')).toThrow();
  });

  test('missing key throws (new contract: refuse to start)', () => {
    expect(() => createCryptoService(undefined)).toThrow(/encryptionKey/);
    expect(() => createCryptoService('')).toThrow(/encryptionKey/);
  });

  test('short key (< 32 chars) throws', () => {
    expect(() => createCryptoService('a'.repeat(31))).toThrow(/32/);
    expect(() => createCryptoService('tiny')).toThrow();
  });

  test('exactly 32 chars is accepted; longer keys are truncated to 32 bytes', () => {
    const exact = createCryptoService('c'.repeat(32));
    expect(exact.decrypt(exact.encrypt('ok'))).toBe('ok');
    // Documented behavior: only the first 32 bytes of the secret are used,
    // so a longer key sharing the same 32-byte prefix interoperates.
    const long = createCryptoService('c'.repeat(32) + 'extra-suffix');
    expect(long.decrypt(exact.encrypt('shared prefix'))).toBe('shared prefix');
    expect(exact.decrypt(long.encrypt('shared prefix back'))).toBe('shared prefix back');
  });
});

// ---------------------------------------------------------------------------
// lib/password — createPasswordService
// ---------------------------------------------------------------------------

describe('lib/password createPasswordService', () => {
  const svc = createPasswordService(makeConfig());

  test('hash/verify roundtrip: correct password verifies true', async () => {
    const hash = await svc.hashPassword('S3cure-Pa55!');
    expect(typeof hash).toBe('string');
    expect(hash).not.toBe('S3cure-Pa55!');
    expect(hash.startsWith('$2')).toBe(true); // bcrypt format
    expect(await svc.verifyPassword('S3cure-Pa55!', hash)).toBe(true);
  });

  test('wrong password verifies false', async () => {
    const hash = await svc.hashPassword('correct horse battery staple');
    expect(await svc.verifyPassword('incorrect horse battery staple', hash)).toBe(false);
    expect(await svc.verifyPassword('', hash)).toBe(false);
  });

  test('hashes are salted: same password hashes to different strings', async () => {
    const h1 = await svc.hashPassword('repeatable');
    const h2 = await svc.hashPassword('repeatable');
    expect(h1).not.toBe(h2);
    expect(await svc.verifyPassword('repeatable', h1)).toBe(true);
    expect(await svc.verifyPassword('repeatable', h2)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// lib/session — createSessionService over a real lib/redis client
// (in-memory fallback, unique namespace per client)
// ---------------------------------------------------------------------------

describe('lib/session createSessionService', () => {
  test('createRedis rejects an unreachable URL when fallback is disabled', async () => {
    const cfg = makeConfig({ allowInMemoryFallback: false });
    await expect(createRedis(cfg)).rejects.toThrow();
  });

  test('issue -> verify roundtrip returns the stored record', async () => {
    const cfg = makeConfig({ sessionTtlSeconds: 3600 });
    const redis = await createRedis(cfg);
    const sessions = createSessionService(cfg, redis);

    const record = await sessions.issue('user-123');
    expect(record.userId).toBe('user-123');
    expect(typeof record.token).toBe('string');
    expect(record.token.length).toBeGreaterThan(32);
    expect(record.id.length).toBeGreaterThan(0);

    const verified = await sessions.verify(record.token);
    expect(verified).toEqual(record);

    // The record lives under the namespaced session key in redis
    const key = redis.buildKey('session', record.token);
    expect(key.startsWith(`${cfg.redis.namespace}:session:`)).toBe(true);
    const stored = await redis.getJSON<typeof record>(key);
    expect(stored?.token).toBe(record.token);
  });

  test('tokens are unique across issues', async () => {
    const cfg = makeConfig();
    const redis = await createRedis(cfg);
    const sessions = createSessionService(cfg, redis);
    const a = await sessions.issue('user-a');
    const b = await sessions.issue('user-a');
    expect(a.token).not.toBe(b.token);
    expect(a.id).not.toBe(b.id);
    // Both are independently verifiable
    expect((await sessions.verify(a.token))?.id).toBe(a.id);
    expect((await sessions.verify(b.token))?.id).toBe(b.id);
  });

  test('verify of garbage token returns null', async () => {
    const cfg = makeConfig();
    const redis = await createRedis(cfg);
    const sessions = createSessionService(cfg, redis);
    expect(await sessions.verify('definitely-not-a-token')).toBeNull();
    expect(await sessions.verify('')).toBeNull();
  });

  test('revoke kills the session', async () => {
    const cfg = makeConfig();
    const redis = await createRedis(cfg);
    const sessions = createSessionService(cfg, redis);

    const record = await sessions.issue('user-revoke');
    expect(await sessions.verify(record.token)).not.toBeNull();

    await sessions.revoke(record.token);
    expect(await sessions.verify(record.token)).toBeNull();
    expect(await redis.getJSON(redis.buildKey('session', record.token))).toBeNull();

    // Revoking again (or a never-issued token) is a no-op, not an error
    await sessions.revoke(record.token);
    await sessions.revoke('never-issued');
  });

  test('TTL field sanity: expiresAt = createdAt + configured ttl', async () => {
    const cfg = makeConfig({ sessionTtlSeconds: 1234 });
    const redis = await createRedis(cfg);
    const sessions = createSessionService(cfg, redis);

    const before = Math.floor(Date.now() / 1000);
    const record = await sessions.issue('user-ttl');
    const after = Math.floor(Date.now() / 1000);

    expect(record.createdAt).toBeGreaterThanOrEqual(before);
    expect(record.createdAt).toBeLessThanOrEqual(after);
    expect(record.expiresAt - record.createdAt).toBe(1234);
  });

  test('TTL falls back to 7 days when configured ttl is falsy', async () => {
    const cfg = makeConfig({ sessionTtlSeconds: 0 });
    const redis = await createRedis(cfg);
    const sessions = createSessionService(cfg, redis);
    const record = await sessions.issue('user-default-ttl');
    expect(record.expiresAt - record.createdAt).toBe(60 * 60 * 24 * 7);
  });

  test('sessions actually expire from the store after the ttl elapses', async () => {
    // Fractional ttl works against the in-memory fallback (expiry is ms-based),
    // letting us observe real expiry without a long sleep.
    const cfg = makeConfig({ sessionTtlSeconds: 0.05 });
    const redis = await createRedis(cfg);
    const sessions = createSessionService(cfg, redis);

    const record = await sessions.issue('user-expiry');
    expect(await sessions.verify(record.token)).not.toBeNull();

    await new Promise((resolve) => {
      setTimeout(resolve, 80);
    });
    expect(await sessions.verify(record.token)).toBeNull();
  });

  test('namespaces isolate session stores between redis clients', async () => {
    const cfgA = makeConfig();
    const cfgB = makeConfig();
    const redisA = await createRedis(cfgA);
    const redisB = await createRedis(cfgB);
    const sessionsA = createSessionService(cfgA, redisA);
    const sessionsB = createSessionService(cfgB, redisB);

    const record = await sessionsA.issue('user-isolated');
    expect((await sessionsA.verify(record.token))?.userId).toBe('user-isolated');
    // A token issued in namespace A does not verify against namespace B
    expect(await sessionsB.verify(record.token)).toBeNull();
  });
});

test('example encryption placeholders cannot start an application', () => {
  expect(() => createCryptoService('CHANGE_ME_64_char_hex_encryption_key')).toThrow();
});
test('the development rate-limit counter remains atomic under concurrent requests and expires', async () => {
  const redis = await createRedis(makeConfig());
  const check = createRateLimiter(redis, 'concurrent', { limit: 5, windowSeconds: 60 });
  const results = await Promise.all(Array.from({ length: 30 }, () => check('same-peer')));
  expect(results.filter((result) => result.allowed)).toHaveLength(5);
  expect(await redis.raw.incr!('expiry-check')).toBe(1);
  await redis.raw.expire!('expiry-check', -1);
  expect(await redis.raw.incr!('expiry-check')).toBe(1);
  await redis.close?.();
});
