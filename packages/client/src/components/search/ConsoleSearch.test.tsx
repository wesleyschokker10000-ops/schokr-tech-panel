// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ConsoleSearch } from './ConsoleSearch';

const state = vi.hoisted(() => ({
  tenant: 'team-a',
  servers: {} as Record<string, any[]>,
  api: null as any,
  select: vi.fn(),
}));
vi.mock('@/api/client', () => ({ useApi: () => state.api }));
vi.mock('@/providers/AuthProvider', () => ({ useAuth: () => ({ token: 'token' }) }));
const tenants = [
  { id: 'team-a', name: 'First team' },
  { id: 'team-b', name: 'Second team' },
];
vi.mock('@/providers/TenantProvider', () => ({
  useTenants: () => ({ tenants, selectedTenantId: state.tenant, setSelectedTenantId: state.select }),
}));
vi.mock('@/providers/DataCacheProvider', () => ({ useDataCache: () => ({ cache: { servers: state.servers } }) }));
vi.mock('@/hooks/useRecentPages', () => ({ useRecentPages: () => ({ recent: [] }) }));

beforeEach(() => {
  vi.useFakeTimers();
  state.tenant = 'team-a';
  state.servers = { 'team-a': [{ id: 'one', name: 'Minecraft' }], 'team-b': [{ id: 'two', name: 'Survival' }] };
  state.select.mockReset();
  state.api = {
    servers: {
      filesList: vi.fn().mockResolvedValue({ items: [{ name: 'server.properties' }] }),
      backupsList: vi.fn().mockResolvedValue({ items: [{ name: 'Nightly backup' }] }),
      schedulesList: vi.fn().mockResolvedValue({ items: [{ name: 'Daily restart' }] }),
    },
  };
});
afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
});

async function type(input: HTMLInputElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

function Path() {
  return <output>{useLocation().pathname}</output>;
}

it.each(['inline', 'dialog'] as const)(
  '%s searches server resources and follows keyboard selection to the same destination',
  async (presentation) => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const close = vi.fn();
    try {
      await act(async () => {
        root.render(
          <MemoryRouter>
            <ConsoleSearch presentation={presentation} onClose={close} />
            <Path />
          </MemoryRouter>,
        );
      });
      const input = container.querySelector('input')!;
      await type(input, 'properties');
      await act(async () => {
        await vi.advanceTimersByTimeAsync(300);
      });
      expect(container.querySelector('[role="option"]')?.textContent).toContain('server.properties');
      expect(state.api.servers.filesList).toHaveBeenCalledTimes(1);
      await act(async () => {
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      });
      expect(container.querySelector('output')?.textContent).toBe('/server/one/files');
      expect(close).toHaveBeenCalledOnce();
    } finally {
      await act(async () => {
        root.unmount();
      });
    }
  },
);

it('uses current routes, switches teams, and never shows the previous team’s resources after switching', async () => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  const render = () =>
    root.render(
      <MemoryRouter>
        <ConsoleSearch presentation="dialog" />
        <Path />
      </MemoryRouter>,
    );
  try {
    await act(async () => {
      render();
    });
    const input = container.querySelector('input')!;
    await type(input, 'properties');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(container.textContent).toContain('server.properties');
    state.tenant = 'team-b';
    await act(async () => {
      render();
    });
    expect(container.textContent).not.toContain('server.properties');
    await type(input, 'store');
    await act(async () => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    expect(container.querySelector('output')?.textContent).toBe('/billing/resources/store');
    await type(input, 'First team');
    await act(async () => {
      (container.querySelector('[role="option"]') as HTMLButtonElement).click();
    });
    expect(state.select).toHaveBeenCalledWith('team-a');
    expect(container.querySelector('output')?.textContent).toBe('/servers');
  } finally {
    await act(async () => {
      root.unmount();
    });
  }
});

it('allows slash in inputs and uses Ctrl-K to focus inline search', async () => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  try {
    await act(async () => {
      root.render(
        <MemoryRouter>
          <ConsoleSearch />
          <textarea aria-label="Editor" />
        </MemoryRouter>,
      );
    });
    const editor = container.querySelector('textarea')!;
    editor.focus();
    const slash = new KeyboardEvent('keydown', { key: '/', bubbles: true, cancelable: true });
    await act(async () => {
      editor.dispatchEvent(slash);
    });
    expect(slash.defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(editor);
    await act(async () => {
      editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, cancelable: true }));
    });
    expect(document.activeElement).toBe(container.querySelector('input'));
  } finally {
    await act(async () => {
      root.unmount();
    });
  }
});
