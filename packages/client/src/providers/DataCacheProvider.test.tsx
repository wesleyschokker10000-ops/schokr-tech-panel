// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DataCacheProvider, useDataCache } from './DataCacheProvider';

const apiRef = vi.hoisted(() => ({ current: null as any }));
vi.mock('@/hooks/useSSE', () => ({ useSSE: () => ({ isConnected: false }) }));
vi.mock('./AuthProvider', () => ({ useAuth: () => ({ token: 'test', isAuthenticated: true, isLoading: false }) }));
vi.mock('./TenantProvider', () => ({ useTenants: () => ({ selectedTenantId: 'team' }) }));
vi.mock('../api/client', () => ({ useApi: () => apiRef.current }));
vi.mock('../components/LoadingScreen', () => ({ LoadingScreen: () => <div>loading</div> }));

afterEach(() => {
  document.body.innerHTML = '';
});

describe('data preload', () => {
  it('shows server pages once the server list arrives, without waiting for optional data', async () => {
    let resolveServers!: (value: { items: never[] }) => void;
    const servers = new Promise<{ items: never[] }>((resolve) => {
      resolveServers = resolve;
    });
    const pending = new Promise<never>(() => {});
    apiRef.current = {
      core: { locations: () => pending, eggs: () => pending },
      tenants: { resources: () => pending, members: () => pending, audit: () => pending },
      wallet: { get: () => pending },
      servers: { list: () => servers },
    };
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(
        <DataCacheProvider>
          <div>server page</div>
        </DataCacheProvider>,
      );
    });
    expect(container.textContent).toContain('loading');
    await act(async () => {
      resolveServers({ items: [] });
    });
    expect(container.textContent).toContain('server page');
    await act(async () => {
      root.unmount();
    });
  });
});

describe('resource refresh after server changes', () => {
  it('releases cached zero balances and ignores a stale preload arriving afterward', async () => {
    let resolvePreload!: (value: any) => void;
    const preload = new Promise((resolve) => {
      resolvePreload = resolve;
    });
    const restored = { remaining: { memoryMb: 4096, diskMb: 10240, cpuPercent: 200 } };
    apiRef.current = {
      core: { locations: async () => ({ items: [] }), eggs: async () => ({ items: [] }) },
      tenants: {
        resources: vi.fn().mockReturnValueOnce(preload).mockResolvedValue(restored),
        audit: async () => ({ items: [] }),
      },
      servers: { list: async () => ({ items: [] }) },
    };
    let context!: ReturnType<typeof useDataCache>;
    function Probe() {
      context = useDataCache();
      return <div>{context.cache.resources.team?.remaining.memoryMb ?? 'pending'}</div>;
    }
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(
          <DataCacheProvider>
            <Probe />
          </DataCacheProvider>,
        );
      });
      await act(async () => {
        await context.refreshServers('team');
      });
      expect(container.textContent).toBe('4096');
      await act(async () => {
        resolvePreload({ remaining: { memoryMb: 0, diskMb: 0, cpuPercent: 0 } });
      });
      expect(container.textContent).toBe('4096');
      // Opening the wizard must also be able to fetch true zero balances.
      apiRef.current.tenants.resources.mockResolvedValue({ remaining: { memoryMb: 0, diskMb: 0, cpuPercent: 0 } });
      await act(async () => {
        await context.refreshResources('team');
      });
      expect(container.textContent).toBe('0');
    } finally {
      await act(async () => {
        root.unmount();
      });
    }
  });
});
