import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import type { ServerWebSocket } from 'bun';
import { ConsoleRelayManager } from '../lib/console-relay';
import { createPteroClient } from '../lib/ptero';
import { createSSEBroadcaster, type LiveUpdateData } from '../lib/sse-broadcast';
import type { PteroClient } from '../lib/ptero';
import { makeTestConfig } from './helpers';

interface WingsFrame {
  event: string;
  args?: unknown[];
}

const TENANT_ID = 'tenant-relay';
const SERVER_ID = 'server-relay';
const PTERO_IDENTIFIER = 'identabc';
const RELAY_KEY = `${TENANT_ID}:${SERVER_ID}`;

// Fake panel state, reset per test
let credentialRequests = 0;
let failCredentialRequests = 0;
let totalUpstreamConnections = 0;
let issuedTokens: string[] = [];
let authedTokens: string[] = [];
let eventsReceived: string[] = [];
const sockets = new Set<ServerWebSocket<unknown>>();

/**
 * Hermetic Wings/panel double on a loopback port: serves the client API
 * websocket-credentials endpoint and the websocket itself, answering the
 * relay's `auth` frame with `auth success` like the real daemon.
 */
const panel = Bun.serve({
  port: 0,
  hostname: '127.0.0.1',
  fetch(req, server): Response | undefined {
    const { pathname } = new URL(req.url);
    if (pathname === '/wings/ws') {
      if (server.upgrade(req)) return undefined;
      return new Response('upgrade failed', { status: 400 });
    }
    const creds = pathname.match(/^\/api\/client\/servers\/([^/]+)\/websocket$/);
    if (req.method === 'GET' && creds) {
      credentialRequests += 1;
      if (failCredentialRequests > 0) {
        failCredentialRequests -= 1;
        return Response.json({ error: 'Temporary panel failure' }, { status: 503 });
      }
      const token = `wings-token-${credentialRequests}`;
      issuedTokens.push(token);
      return Response.json({ data: { token, socket: `ws://127.0.0.1:${server.port}/wings/ws` } });
    }
    return Response.json({ error: 'Unhandled fake panel path', path: pathname }, { status: 404 });
  },
  websocket: {
    open(ws) {
      sockets.add(ws);
      totalUpstreamConnections += 1;
    },
    message(ws, raw) {
      let frame: WingsFrame;
      try {
        frame = JSON.parse(String(raw)) as WingsFrame;
      } catch {
        return;
      }
      eventsReceived.push(frame.event);
      if (frame.event === 'auth') {
        authedTokens.push(String(frame.args?.[0] ?? ''));
        ws.send(JSON.stringify({ event: 'auth success', args: [] }));
      }
    },
    close(ws) {
      sockets.delete(ws);
    },
  },
});

function sendFrameToAll(frame: WingsFrame): void {
  for (const ws of sockets) {
    ws.send(JSON.stringify(frame));
  }
}

async function waitFor(cond: () => boolean, what: string, timeoutMs = 4000): Promise<void> {
  const start = Date.now();
  while (!cond()) {
    if (Date.now() - start > timeoutMs) throw new Error(`Timed out waiting for: ${what}`);
    await Bun.sleep(10);
  }
}

function consoleLine(update: LiveUpdateData): string | null {
  if (update.type !== 'console_output') return null;
  const data = update.data;
  if (data && typeof data === 'object' && 'line' in data) {
    const line = data.line;
    if (typeof line === 'string') return line;
  }
  return null;
}

/** Peeks at the private refcount to assert viewer accounting directly. */
function listenerCount(manager: ConsoleRelayManager, key: string): number | undefined {
  const relays = (manager as unknown as { relays: Map<string, { listeners: number }> }).relays;
  return relays.get(key)?.listeners;
}

let ptero: PteroClient;
let relay: ConsoleRelayManager;
let updates: LiveUpdateData[];

beforeAll(async () => {
  const cfg = await makeTestConfig({
    pterodactyl: { url: `http://127.0.0.1:${panel.port}`, apiKey: 'fake-app-key', clientKey: 'fake-client-key' },
  });
  ptero = createPteroClient(cfg);
});

beforeEach(() => {
  credentialRequests = 0;
  failCredentialRequests = 0;
  totalUpstreamConnections = 0;
  issuedTokens = [];
  authedTokens = [];
  eventsReceived = [];
  expect(sockets.size).toBe(0);
  const sse = createSSEBroadcaster();
  updates = [];
  sse.on('update', (update: LiveUpdateData) => {
    updates.push(update);
  });
  relay = new ConsoleRelayManager(sse, ptero);
});

afterEach(async () => {
  await relay.close();
  await waitFor(() => sockets.size === 0, 'relay cleanup');
});

afterAll(() => {
  panel.stop(true);
});

describe('ConsoleRelayManager attach/detach lifecycle', () => {
  test('simultaneous attaches share one credential fetch and one upstream websocket', async () => {
    await Promise.all(Array.from({ length: 8 }, () => relay.attach(TENANT_ID, SERVER_ID, PTERO_IDENTIFIER)));
    await waitFor(() => sockets.size === 1 && eventsReceived.includes('send logs'), 'one authenticated upstream');
    expect(credentialRequests).toBe(1);
    expect(totalUpstreamConnections).toBe(1);
    expect(listenerCount(relay, RELAY_KEY)).toBe(8);
    expect(eventsReceived.filter((event) => event === 'send logs')).toHaveLength(1);
    await relay.close();
    await waitFor(() => sockets.size === 0, 'all viewers closed');
  });
  test('first attach fetches credentials, connects upstream, counts the viewer, and relays output', async () => {
    await relay.attach(TENANT_ID, SERVER_ID, PTERO_IDENTIFIER);

    expect(credentialRequests).toBe(1);
    expect(listenerCount(relay, RELAY_KEY)).toBe(1);

    await waitFor(() => sockets.size === 1, 'upstream websocket connected');
    await waitFor(() => authedTokens.length === 1, 'auth frame received');
    expect(authedTokens[0]).toBe(issuedTokens[0]);
    await waitFor(() => eventsReceived.includes('send logs'), 'post-auth handshake (send logs)');
    expect(eventsReceived).toContain('send stats');

    sendFrameToAll({ event: 'console output', args: ['hello from wings'] });
    await waitFor(() => updates.some((u) => consoleLine(u) === 'hello from wings'), 'console_output broadcast');
    const update = updates.find((u) => consoleLine(u) === 'hello from wings');
    expect(update?.tenantId).toBe(TENANT_ID);
    expect((update?.data as { serverId: string } | undefined)?.serverId).toBe(SERVER_ID);

    await relay.detach(TENANT_ID, SERVER_ID);
    await waitFor(() => sockets.size === 0, 'upstream websocket closed after cleanup');
  });

  test('relays Wings transfer counters and status to the scoped server stream', async () => {
    await relay.attach(TENANT_ID, SERVER_ID, PTERO_IDENTIFIER);
    await waitFor(() => authedTokens.length === 1, 'authenticated');
    sendFrameToAll({ event: 'transfer logs', args: ['Uploading [============             ] 512.0 MiB / 1.0 GiB'] });
    await waitFor(() => updates.some((u) => consoleLine(u)?.includes('512.0 MiB')), 'transfer progress');
    expect(updates.find((u) => consoleLine(u)?.includes('512.0 MiB'))?.tenantId).toBe(TENANT_ID);
    sendFrameToAll({ event: 'transfer status', args: ['cancelling'] });
    await waitFor(() => updates.some((u) => consoleLine(u) === '[transfer status] cancelling'), 'transfer status');
  });

  test('second viewer reuses the upstream connection and the first detach keeps it alive', async () => {
    await relay.attach(TENANT_ID, SERVER_ID, PTERO_IDENTIFIER);
    await waitFor(() => sockets.size === 1 && eventsReceived.includes('send logs'), 'first viewer connected');

    await relay.attach(TENANT_ID, SERVER_ID, PTERO_IDENTIFIER);
    expect(listenerCount(relay, RELAY_KEY)).toBe(2);
    expect(credentialRequests).toBe(1);
    expect(totalUpstreamConnections).toBe(1);

    await relay.detach(TENANT_ID, SERVER_ID);
    expect(listenerCount(relay, RELAY_KEY)).toBe(1);

    await Bun.sleep(300);
    expect(sockets.size).toBe(1);
    expect(totalUpstreamConnections).toBe(1);

    sendFrameToAll({ event: 'console output', args: ['still relaying'] });
    await waitFor(
      () => updates.some((u) => consoleLine(u) === 'still relaying'),
      'relay still live after first detach',
    );

    await relay.detach(TENANT_ID, SERVER_ID);
    await waitFor(() => sockets.size === 0, 'upstream websocket closed after cleanup');
  });

  test('last detach tears down the upstream connection without reconnecting', async () => {
    await relay.attach(TENANT_ID, SERVER_ID, PTERO_IDENTIFIER);
    await waitFor(() => sockets.size === 1, 'upstream websocket connected');

    await relay.detach(TENANT_ID, SERVER_ID);
    expect(listenerCount(relay, RELAY_KEY)).toBeUndefined();
    await waitFor(() => sockets.size === 0, 'upstream websocket closed');

    // The relay schedules reconnects 1500ms after unexpected closes; a torn-down
    // relay must not resurrect the connection or refetch credentials.
    await Bun.sleep(1700);
    expect(sockets.size).toBe(0);
    expect(totalUpstreamConnections).toBe(1);
    expect(credentialRequests).toBe(1);
  });

  test('reattach after teardown establishes a fresh upstream connection', async () => {
    await relay.attach(TENANT_ID, SERVER_ID, PTERO_IDENTIFIER);
    await waitFor(() => sockets.size === 1, 'first upstream websocket connected');
    await relay.detach(TENANT_ID, SERVER_ID);
    await waitFor(() => sockets.size === 0, 'first upstream websocket closed');

    await relay.attach(TENANT_ID, SERVER_ID, PTERO_IDENTIFIER);
    expect(credentialRequests).toBe(2);
    expect(listenerCount(relay, RELAY_KEY)).toBe(1);
    await waitFor(() => sockets.size === 1 && totalUpstreamConnections === 2, 'second upstream websocket connected');
    await waitFor(() => authedTokens.length === 2, 'second auth frame received');
    expect(authedTokens[1]).toBe(issuedTokens[1]);
    await waitFor(() => eventsReceived.filter((e) => e === 'send logs').length === 2, 'second handshake completed');

    sendFrameToAll({ event: 'console output', args: ['back online'] });
    await waitFor(() => updates.some((u) => consoleLine(u) === 'back online'), 'console_output after reattach');

    await relay.detach(TENANT_ID, SERVER_ID);
    await waitFor(() => sockets.size === 0, 'upstream websocket closed after cleanup');
  });

  test('retries a failed credential refresh after an upstream disconnect', async () => {
    await relay.attach(TENANT_ID, SERVER_ID, PTERO_IDENTIFIER);
    await waitFor(() => sockets.size === 1, 'first upstream websocket connected');

    failCredentialRequests = 1;
    for (const socket of sockets) socket.close(1012, 'restart');
    await waitFor(
      () => credentialRequests >= 3 && sockets.size === 1 && authedTokens.at(-1) === issuedTokens.at(-1),
      'relay recovered after temporary panel failure',
      7500,
    );
    expect(authedTokens.at(-1)).toBe(issuedTokens.at(-1));

    await relay.detach(TENANT_ID, SERVER_ID);
    await waitFor(() => sockets.size === 0, 'upstream websocket closed after cleanup');
  }, 10000);

  test('renews an expiring Wings token without replacing the active socket', async () => {
    await relay.attach(TENANT_ID, SERVER_ID, PTERO_IDENTIFIER);
    await waitFor(() => authedTokens.length === 1, 'first auth frame received');
    sendFrameToAll({ event: 'token expiring' });
    await waitFor(() => authedTokens.length === 2, 'renewed auth frame received');
    expect(credentialRequests).toBe(2);
    expect(totalUpstreamConnections).toBe(1);
    expect(authedTokens[1]).toBe(issuedTokens[1]);
    sendFrameToAll({ event: 'console output', args: ['after renewal'] });
    await waitFor(() => updates.some((update) => consoleLine(update) === 'after renewal'), 'output after renewal');
  });

  test('reconnects with fresh credentials when Wings rejects an expired token', async () => {
    await relay.attach(TENANT_ID, SERVER_ID, PTERO_IDENTIFIER);
    await waitFor(() => authedTokens.length === 1, 'first auth frame received');
    sendFrameToAll({ event: 'token expired' });
    await waitFor(() => authedTokens.length === 2, 'fresh auth frame received after expiration');
    expect(totalUpstreamConnections).toBe(2);
    expect(authedTokens[1]).toBe(issuedTokens[1]);
  });
});

test('a new viewer cannot reuse a detached connection attempt while old credentials are still pending', async () => {
  let release!: (value: { token: string; socket: string }) => void;
  const pending = new Promise<{ token: string; socket: string }>((resolve) => {
    release = resolve;
  });
  let calls = 0;
  const currentPtero = {
    ...ptero,
    getWebSocketCredentials: async (identifier: string) =>
      ++calls === 1 ? pending : ptero.getWebSocketCredentials(identifier),
  };
  relay = new ConsoleRelayManager(createSSEBroadcaster(), currentPtero);
  const staleAttach = relay.attach(TENANT_ID, SERVER_ID, PTERO_IDENTIFIER);
  await relay.detach(TENANT_ID, SERVER_ID);
  await relay.attach(TENANT_ID, SERVER_ID, PTERO_IDENTIFIER);
  release({ token: 'stale-token', socket: `ws://127.0.0.1:${panel.port}/wings/ws` });
  await staleAttach;
  await waitFor(() => sockets.size === 1 && authedTokens.length === 1, 'fresh authenticated connection');
  expect(calls).toBe(2);
  expect(totalUpstreamConnections).toBe(1);
  expect(listenerCount(relay, RELAY_KEY)).toBe(1);
  expect(authedTokens).not.toContain('stale-token');
});
test('an initial credential failure recovers automatically while its viewer remains subscribed', async () => {
  failCredentialRequests = 1;
  await expect(relay.attach(TENANT_ID, SERVER_ID, PTERO_IDENTIFIER)).rejects.toThrow();
  await waitFor(() => sockets.size === 1 && authedTokens.length === 1, 'automatic credential recovery');
  await waitFor(
    () =>
      updates.some(
        (update) => update.type === 'console_connection' && (update.data as { state: string }).state === 'connected',
      ),
    'recovered relay acknowledged authentication',
  );
  expect(credentialRequests).toBe(2);
  expect(listenerCount(relay, RELAY_KEY)).toBe(1);
  expect(
    updates
      .filter((update) => update.type === 'console_connection')
      .map((update) => (update.data as { state: string }).state),
  ).toContain('connected');
});
