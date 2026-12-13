/**
 * Controlled transport comparison against one local fake Wings endpoint.
 * No real server is started, stopped, or sent a command.
 * Run: bun packages/server/bench/console-transport.ts
 */
import WebSocket from 'ws';
import { ConsoleRelayManager } from '../lib/console-relay';
import { createPteroClient } from '../lib/ptero';
import { createSSEBroadcaster } from '../lib/sse-broadcast';
import type { ServerConfig } from '../../types';

type Frame = { event: string; args?: unknown[] };
const listeners = new Set<{ send: (data: string) => void }>();
const mock = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  fetch(request, server) {
    const path = new URL(request.url).pathname;
    if (path === '/ws') return server.upgrade(request) ? undefined : new Response('Upgrade failed', { status: 400 });
    if (path === '/api/client/servers/test/websocket') {
      return Response.json({ data: { token: 'benchmark-token', socket: `ws://127.0.0.1:${server.port}/ws` } });
    }
    if (path === '/api/client/servers/test/power' && request.method === 'POST') {
      queueMicrotask(() => {
        for (const ws of listeners) ws.send(JSON.stringify({ event: 'status', args: ['running'] }));
      });
      return new Response(null, { status: 204 });
    }
    return new Response('Not found', { status: 404 });
  },
  websocket: {
    open(ws) {
      listeners.add(ws);
    },
    close(ws) {
      listeners.delete(ws);
    },
    message(ws, raw) {
      const frame = JSON.parse(String(raw)) as Frame;
      if (frame.event === 'auth') ws.send(JSON.stringify({ event: 'auth success', args: [] }));
      if (frame.event === 'send stats') ws.send(JSON.stringify({ event: 'stats', args: ['{"state":"offline"}'] }));
      if (frame.event === 'set state') ws.send(JSON.stringify({ event: 'status', args: ['running'] }));
    },
  },
});

const cfg = {
  pterodactyl: {
    url: `http://127.0.0.1:${mock.port}`,
    apiKey: 'benchmark',
    clientKey: 'benchmark',
  },
} as ServerConfig;
const ptero = createPteroClient(cfg);
const directSetup: number[] = [],
  relaySetup: number[] = [],
  directPower: number[] = [],
  relayPower: number[] = [];
const N = Number(process.argv[2] ?? 100);
const waitFor = <T>(subscribe: (done: (value: T) => void) => void): Promise<T> =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Benchmark timeout')), 3000);
    subscribe((value) => {
      clearTimeout(timer);
      resolve(value);
    });
  });

try {
  for (let i = 0; i < N; i++) {
    const start = performance.now();
    const { socket, token } = await ptero.getWebSocketCredentials('test');
    const ws = new WebSocket(socket);
    const firstStats = waitFor<void>((done) => {
      ws.on('open', () => ws.send(JSON.stringify({ event: 'auth', args: [token] })));
      ws.on('message', (raw) => {
        const frame = JSON.parse(String(raw)) as Frame;
        if (frame.event === 'auth success') ws.send(JSON.stringify({ event: 'send stats', args: [null] }));
        if (frame.event === 'stats') done();
      });
    });
    await firstStats;
    directSetup.push(performance.now() - start);
    const powerStart = performance.now();
    const powerReceived = waitFor<void>((done) => {
      ws.once('message', (raw) => {
        if ((JSON.parse(String(raw)) as Frame).event === 'status') done();
      });
    });
    ws.send(JSON.stringify({ event: 'set state', args: ['start'] }));
    await powerReceived;
    directPower.push(performance.now() - powerStart);
    ws.close();

    const sse = createSSEBroadcaster();
    const relay = new ConsoleRelayManager(sse, ptero);
    let statsDone: (() => void) | null = null;
    let powerDone: (() => void) | null = null;
    sse.registerClient(`client-${i}`, 'user', ['tenant'], {
      write(update) {
        if (update.type === 'server_stats') statsDone?.();
        if (update.type === 'server_status') powerDone?.();
      },
    });
    const relayStart = performance.now();
    const relayedStats = waitFor<void>((done) => {
      statsDone = done;
    });
    await relay.attach('tenant', 'server', 'test');
    await relayedStats;
    relaySetup.push(performance.now() - relayStart);
    const relayPowerStart = performance.now();
    const relayedPower = waitFor<void>((done) => {
      powerDone = done;
    });
    await ptero.sendPowerSignal('test', 'start');
    await relayedPower;
    relayPower.push(performance.now() - relayPowerStart);
    await relay.detach('tenant', 'server');
    sse.unregisterClient(`client-${i}`);
  }
  const report = (samples: number[]) => {
    const sorted = samples.slice().toSorted((a, b) => a - b);
    return {
      medianMs: Number(sorted[Math.floor(sorted.length / 2)].toFixed(2)),
      p95Ms: Number(sorted[Math.floor(sorted.length * 0.95)].toFixed(2)),
    };
  };
  console.log(
    JSON.stringify(
      {
        iterations: N,
        direct: { setup: report(directSetup), power: report(directPower) },
        relay: { setup: report(relaySetup), power: report(relayPower) },
      },
      null,
      2,
    ),
  );
} finally {
  void mock.stop(true);
}
