import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useConsolePage } from './useConsolePage';

const mocks = vi.hoisted(() => ({
  onUpdate: null as ((event: unknown) => void) | null,
  command: vi.fn(),
  power: vi.fn(),

  notify: vi.fn(),
  navigate: vi.fn(),
  api: { servers: { details: vi.fn().mockResolvedValue({}) } },
  cache: {
    servers: { team: [{ id: 'server', tenantId: 'team', eggId: 42, memoryMb: 512, diskMb: 1024, cpuPercent: 100 }] },
    serverDetails: {},
    eggs: [{ eggId: 42, name: 'Paper Minecraft' }],
  },
}));
vi.mock('@/providers/AuthProvider', () => ({ useAuth: () => ({ token: 'token' }) }));
vi.mock('@/providers/TenantProvider', () => ({ useTenants: () => ({ selectedTenantId: 'team' }) }));
vi.mock('@/providers/DataCacheProvider', () => ({ useDataCache: () => ({ cache: mocks.cache }) }));
vi.mock('@/api/client', () => ({ useApi: () => mocks.api }));
vi.mock('@/api/servers', () => ({
  useServersApi: () => ({ sendServerCommand: mocks.command, sendServerPower: mocks.power }),
}));
vi.mock('@/components/ui/Alert', () => ({ useAlert: () => ({ notify: mocks.notify }) }));
vi.mock('@/hooks/useSSE', async () => {
  const React = await import('react');
  return {
    useSSE: (options: { serverIds?: string[]; onUpdate: (event: unknown) => void }) => {
      mocks.onUpdate = options.onUpdate;
      const serverId = options.serverIds?.[0];
      React.useEffect(() => {
        if (serverId)
          options.onUpdate({ type: 'console_connection', tenantId: 'team', data: { serverId, state: 'connected' } });
      }, [serverId]);
      return { reconnect: () => {} };
    },
  };
});
vi.mock('react-router-dom', () => ({ useParams: () => ({ serverId: 'server' }), useNavigate: () => mocks.navigate }));

let root: Root | undefined;
let state: ReturnType<typeof useConsolePage>;
let element: HTMLDivElement;
function Harness() {
  state = useConsolePage();
  return (
    <form onSubmit={state.handleCommandSubmit}>
      <input
        value={state.command}
        onChange={(event) => state.setCommand(event.target.value)}
        onKeyDown={state.handleKeyDown}
      />
    </form>
  );
}
async function mount() {
  element = document.createElement('div');
  document.body.append(element);
  root = createRoot(element);
  await act(async () => {
    root!.render(<Harness />);
  });
}
afterEach(async () => {
  await act(async () => {
    root?.unmount();
  });
  document.body.innerHTML = '';
  vi.clearAllMocks();
});

describe('console submission regressions', () => {
  it('sends one command for duplicate submit events', async () => {
    let finish!: () => void;
    mocks.command.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    await mount();
    await act(async () => {
      state.setCommand('TPS');
    });
    await act(async () => {
      element.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      element.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(mocks.command).toHaveBeenCalledExactlyOnceWith('server', 'team', 'tps', expect.any(String));
    await act(async () => {
      finish();
    });
    expect(state.command).toBe('');
    await act(async () => {
      element.querySelector('input')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    });
    expect(state.command).toBe('tps');
  });
  it('does not submit repeated Enter or an IME composition event', async () => {
    await mount();
    for (const init of [{ repeat: true }, { isComposing: true }]) {
      const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, ...init });
      element.querySelector('input')!.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(true);
    }
    expect(mocks.command).not.toHaveBeenCalled();
  });
  it('prevents simultaneous power actions while the first request is pending', async () => {
    let finish!: () => void;
    mocks.power.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    await mount();
    await act(async () => {
      void state.sendPowerAction('restart');
      void state.sendPowerAction('restart');
    });
    expect(mocks.power).toHaveBeenCalledExactlyOnceWith('server', 'team', 'restart', expect.any(String));
    await act(async () => {
      finish();
    });
  });
});

it('reuses an uncertain command intent on retry and starts a new intent after an acknowledged success', async () => {
  mocks.command.mockRejectedValueOnce(new Error('response lost')).mockResolvedValue(undefined);
  await mount();
  await act(async () => {
    state.setCommand('TPS');
  });
  const submit = () =>
    element.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  await act(async () => {
    submit();
  });
  expect(state.command).toBe('TPS');
  await act(async () => {
    submit();
  });
  expect(mocks.command).toHaveBeenCalledTimes(2);
  expect(mocks.command.mock.calls[1][3]).toBe(mocks.command.mock.calls[0][3]);
  await act(async () => {
    state.setCommand('TPS');
  });
  await act(async () => {
    submit();
  });
  expect(mocks.command.mock.calls[2][3]).not.toBe(mocks.command.mock.calls[1][3]);
});

it('revalidates authoritative lifecycle on late installation events instead of locking the console', async () => {
  const changed = vi.fn();
  window.addEventListener('server-lifecycle-change', changed);
  try {
    await mount();
    await act(async () => {
      mocks.onUpdate?.({ type: 'install_started', tenantId: 'team', data: { serverId: 'server' } });
      mocks.onUpdate?.({ type: 'server_status', tenantId: 'team', data: { serverId: 'server', status: 'offline' } });
    });
    expect(changed).toHaveBeenCalledOnce();
    expect((changed.mock.calls[0][0] as CustomEvent).detail.path).toBe('api/tenants/team/servers/server/lifecycle');
    expect(state.connected).toBe(true);
    expect(state.serverStatus).toBe('offline');
    await act(async () => {
      mocks.onUpdate?.({ type: 'install_completed', tenantId: 'team', data: { serverId: 'server' } });
    });
    expect(changed).toHaveBeenCalledTimes(2);
  } finally {
    window.removeEventListener('server-lifecycle-change', changed);
  }
});
