import { describe, expect, test } from 'bun:test';
import { SSEBroadcaster, type LiveUpdateData } from '../lib/sse-broadcast';

const output: LiveUpdateData = {
  type: 'console_output',
  tenantId: 'team',
  data: { serverId: 'server', line: 'hello' },
};
const credits: LiveUpdateData = {
  type: 'credits_updated',
  tenantId: 'team',
  data: { tenantId: 'team', balanceCents: 100 },
};

describe('bounded live update delivery', () => {
  test('unrequested server output cannot flood the authorization queue of a scoped subscriber', async () => {
    const broadcaster = new SSEBroadcaster();
    const events: LiveUpdateData[] = [];
    let closed = false;
    broadcaster.registerClient('scoped', 'user', ['team'], {
      accept: (event) => event.type === 'credits_updated',
      authorize: async () => true,
      write: (event) => events.push(event),
      close: () => {
        closed = true;
      },
    });
    for (let i = 0; i < 1000; i++) broadcaster.broadcast(output);
    broadcaster.broadcast(credits);
    await Bun.sleep(0);
    expect(closed).toBe(false);
    expect(events).toEqual([credits]);
  });
  test('replays console history but never replays an old financial snapshot', () => {
    const broadcaster = new SSEBroadcaster();
    broadcaster.registerClient('first', 'user', ['team'], { write: () => {} });
    broadcaster.broadcast(output);
    broadcaster.broadcast(credits);
    const replay: LiveUpdateData[] = [];
    broadcaster.registerClient('second', 'user', ['team'], { write: (event) => replay.push(event) });
    expect(replay).toEqual([output]);
    broadcaster.unregisterClient('first');
    broadcaster.unregisterClient('second');
    const afterLastDisconnect: LiveUpdateData[] = [];
    broadcaster.registerClient('third', 'user', ['team'], { write: (event) => afterLastDisconnect.push(event) });
    expect(afterLastDisconnect).toEqual([]);
  });
  test('does not replay lifecycle events that can strand an installed offline server', () => {
    const broadcaster = new SSEBroadcaster();
    const first: LiveUpdateData[] = [];
    broadcaster.registerClient('first', 'user', ['team'], { write: (event) => first.push(event) });
    const events: LiveUpdateData[] = [
      { type: 'install_started', tenantId: 'team', data: { serverId: 'server' } },
      { type: 'install_completed', tenantId: 'team', data: { serverId: 'server' } },
      { type: 'server_status', tenantId: 'team', data: { serverId: 'server', status: 'offline' } },
      { type: 'console_connection', tenantId: 'team', data: { serverId: 'server', state: 'failed' } },
    ];
    for (const event of events) broadcaster.broadcast(event);
    broadcaster.broadcast(output);
    expect(first).toEqual([...events, output]);
    const replay: LiveUpdateData[] = [];
    broadcaster.registerClient('second', 'user', ['team'], { write: (event) => replay.push(event) });
    expect(replay).toEqual([output]);
  });

  test('checks current authorization before replaying private history', async () => {
    const broadcaster = new SSEBroadcaster();
    broadcaster.registerClient('first', 'owner', ['team'], { write: () => {} });
    broadcaster.broadcast(output);
    const replay: LiveUpdateData[] = [];
    broadcaster.registerClient('restricted', 'user', ['team'], {
      write: (event) => replay.push(event),
      authorize: async () => false,
    });
    await Bun.sleep(0);
    expect(replay).toEqual([]);
  });
  test('a slow authorization queue is bounded and closes its stream once', async () => {
    const broadcaster = new SSEBroadcaster();
    let closed = 0;
    let delivered = 0;
    broadcaster.registerClient('slow', 'user', ['team'], {
      write: () => {
        delivered++;
      },
      authorize: async () => true,
      close: () => {
        closed++;
      },
    });
    for (let i = 0; i < 1000; i++) broadcaster.broadcast(output);
    await Bun.sleep(0);
    expect(closed).toBe(1);
    expect(delivered).toBe(0);
  });
  test('an authorization query finishing after disconnect cannot write to the retired stream', async () => {
    const broadcaster = new SSEBroadcaster();
    let finish!: (allowed: boolean) => void;
    let delivered = 0;
    const authorization = new Promise<boolean>((resolve) => {
      finish = resolve;
    });
    broadcaster.registerClient('closed', 'user', ['team'], {
      write: () => {
        delivered++;
      },
      authorize: () => authorization,
    });
    broadcaster.broadcast(output);
    await Promise.resolve();
    broadcaster.unregisterClient('closed');
    finish(true);
    await Bun.sleep(0);
    expect(delivered).toBe(0);
  });
});
