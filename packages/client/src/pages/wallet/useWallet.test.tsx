import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { useWallet } from './useWallet';
import type { SSEUpdate } from '@/hooks/useSSE';

const fixture = vi.hoisted(() => ({
  update: undefined as ((event: SSEUpdate) => void) | undefined,
  get: vi.fn(),
  transactions: vi.fn(async () => ({ items: [], meta: { total: 0 } })),
}));
vi.mock('@/providers/AuthProvider', () => ({ useAuth: () => ({ token: 'test' }) }));
vi.mock('@/api/client', () => {
  const api = { wallet: { get: fixture.get, transactions: fixture.transactions } };
  return { useApi: () => api };
});
vi.mock('@/hooks/useSSE', () => ({
  useSSE: (options: { onUpdate: (event: SSEUpdate) => void }) => {
    fixture.update = options.onUpdate;
    return { isConnected: false };
  },
}));

it('applies live balances without another wallet request and rejects an older in-flight response', async () => {
  let resolveWallet!: (value: unknown) => void;
  fixture.get.mockImplementation(
    () =>
      new Promise((resolve) => {
        resolveWallet = resolve;
      }),
  );
  const container = document.createElement('div');
  const root = createRoot(container);
  function Wallet() {
    const wallet = useWallet('team');
    return (
      <output>
        {wallet.balanceCents}:{String(wallet.loading)}
      </output>
    );
  }
  try {
    await act(async () => root.render(<Wallet />));
    expect(fixture.get).toHaveBeenCalledTimes(1);
    await act(async () =>
      fixture.update!({ type: 'credits_updated', tenantId: 'team', data: { tenantId: 'team', balanceCents: 900 } }),
    );
    expect(container.textContent).toBe('900:false');
    expect(fixture.get).toHaveBeenCalledTimes(1);
    await act(async () => resolveWallet({ balanceCents: 100, paymentsEnabled: true, handle: 'wallet' }));
    expect(container.textContent).toBe('900:false');
    await act(async () =>
      fixture.update!({
        type: 'credits_updated',
        tenantId: 'another-team',
        data: { tenantId: 'another-team', balanceCents: 1 },
      }),
    );
    expect(container.textContent).toBe('900:false');
  } finally {
    await act(async () => root.unmount());
  }
});
