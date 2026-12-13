import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSSE } from './useSSE';

class MockEventSource extends EventTarget {
  static instances: MockEventSource[] = [];
  close = vi.fn();
  constructor(readonly url: string) {
    super();
    MockEventSource.instances.push(this);
  }
  message(data: unknown) {
    this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(data) }));
  }
}
let root: Root;
let state: ReturnType<typeof useSSE>;
let options: Parameters<typeof useSSE>[0];
function Harness() {
  state = useSSE(options);
  return null;
}
async function render(next: typeof options) {
  options = next;
  await act(async () => root.render(<Harness />));
}
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('EventSource', MockEventSource);
  MockEventSource.instances = [];
  localStorage.clear();
  localStorage.setItem('manhattan_token', 'test-session');
  const container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = '';
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('authenticated live updates', () => {
  it('canonicalizes scoped server subscriptions without opening extra streams on equivalent rerenders', async () => {
    await render({ tenantIds: ['team'], serverIds: ['b', 'a', 'a'] });
    const connection = MockEventSource.instances[0];
    const url = new URL(connection.url, window.location.origin);
    expect(url.searchParams.get('token')).toBe('test-session');
    expect(url.searchParams.get('tenants')).toBe('team');
    expect(url.searchParams.get('servers')).toBe('a,b');
    await render({ tenantIds: ['team'], serverIds: ['a', 'b'] });
    expect(MockEventSource.instances).toHaveLength(1);
    await render({ tenantIds: ['other'], serverIds: ['c'] });
    expect(connection.close).toHaveBeenCalledTimes(1);
    expect(MockEventSource.instances).toHaveLength(2);
  });
  it('delivers valid global AFK aggregates and tenant credits while rejecting malformed payloads', async () => {
    const onUpdate = vi.fn();
    await render({ tenantIds: ['team'], onUpdate });
    const connection = MockEventSource.instances[0];
    const aggregate = {
      type: 'afk_stats',
      data: { activeCount: 4, partyMultiplier: 1.1, ratePerMinuteCents: 35, estimatedPerMinuteCents: 39 },
    };
    const credits = { type: 'credits_updated', tenantId: 'team', data: { tenantId: 'team', balanceCents: 123 } };
    await act(async () => {
      connection.message({ type: 'connected' });
      connection.message(aggregate);
      connection.message(credits);
      connection.message({ ...credits, data: { balanceCents: 'invalid' } });
      connection.message({ type: 'unknown_event', data: {} });
    });
    expect(state.isConnected).toBe(true);
    expect(onUpdate.mock.calls.map(([event]) => event)).toEqual([aggregate, credits]);
  });
  it('ignores events from retired streams and cancels every timer when the scope becomes empty', async () => {
    const onUpdate = vi.fn();
    await render({ tenantIds: ['team'], onUpdate });
    const old = MockEventSource.instances[0];
    await render({ tenantIds: ['other'], onUpdate });
    const current = MockEventSource.instances[1];
    await act(async () => {
      current.message({ type: 'connected' });
      old.message({ type: 'credits_updated', tenantId: 'team', data: { tenantId: 'team', balanceCents: 1 } });
      old.dispatchEvent(new Event('error'));
    });
    expect(state.isConnected).toBe(true);
    expect(onUpdate).not.toHaveBeenCalled();
    await render({ tenantIds: [], onUpdate });
    expect(current.close).toHaveBeenCalledTimes(1);
    expect(state.isConnected).toBe(false);
    await act(async () => vi.advanceTimersByTimeAsync(60_000));
    expect(MockEventSource.instances).toHaveLength(2);
  });
  it('manual reconnect replaces one stream and resets its connection state', async () => {
    await render({ tenantIds: ['team'] });
    const original = MockEventSource.instances[0];
    await act(async () => original.message({ type: 'connected' }));
    await act(async () => state.reconnect());
    expect(original.close).toHaveBeenCalledTimes(1);
    expect(MockEventSource.instances).toHaveLength(2);
    expect(state.isConnected).toBe(false);
  });
});
