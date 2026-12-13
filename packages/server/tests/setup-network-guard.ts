/**
 * Test preload: blocks non-loopback network access through global fetch.
 *
 * Loaded via bunfig.toml [test].preload, so it runs before any test module.
 * Suites that monkey-patch globalThis.fetch therefore wrap THIS guard, and
 * their pass-through calls for unmatched URLs land here and are checked.
 * Set LIVE_TESTS=1 to allow real hosts (live integration runs).
 */
const baseFetch = globalThis.fetch;

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '0.0.0.0', '::1', '[::1]']);

function targetUrl(input: Parameters<typeof fetch>[0]): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.toString();
  if (input instanceof Request) return input.url;
  return String(input);
}

function testLocationFromStack(stack: string | undefined): string {
  const frame = (stack ?? '').split('\n').find((line) => line.includes('.test.ts'));
  return frame ? frame.trim().replace(/^at\s+/, '') : 'unknown test (no .test.ts frame in stack)';
}

const guardedFetch = ((input: Parameters<typeof fetch>[0], init?: RequestInit) => {
  if (process.env.LIVE_TESTS === '1') return baseFetch(input, init);
  const url = targetUrl(input);
  let hostname = '';
  try {
    hostname = new URL(url).hostname;
  } catch {
    hostname = '';
  }
  if (!LOOPBACK_HOSTS.has(hostname)) {
    throw new Error(
      `[network-guard] Blocked non-loopback fetch to ${url} from ${testLocationFromStack(new Error().stack)}. ` +
        'Tests must target a fake panel (see startFakePanel in tests/helpers.ts) or run with LIVE_TESTS=1.',
    );
  }
  return baseFetch(input, init);
}) as typeof fetch;

globalThis.fetch = guardedFetch;
