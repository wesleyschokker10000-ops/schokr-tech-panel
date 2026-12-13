// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { ResourcesPage } from './Resources';
const mock = vi.hoisted(() => ({
  api: { servers: { list: vi.fn(), updateResources: vi.fn() }, tenants: { resources: vi.fn() } },
  refresh: vi.fn(),
  notify: vi.fn(),
}));
vi.mock('@/providers/AuthProvider', () => ({ useAuth: () => ({ token: 'test' }) }));
vi.mock('@/providers/TenantProvider', () => ({ useTenants: () => ({ selectedTenantId: 'team' }) }));
vi.mock('@/providers/DataCacheProvider', () => ({ useDataCache: () => ({ refreshServers: mock.refresh }) }));
vi.mock('@/api/client', () => ({ useApi: () => mock.api }));
vi.mock('@/components/ui/Alert', () => ({ useAlert: () => ({ notify: mock.notify }) }));
vi.mock('./ServerPageCrumb', () => ({ ServerPageCrumb: () => null }));
const server = { id: 'one', name: 'Survival', memoryMb: 1024, diskMb: 1024, cpuPercent: 100 };
const resources = {
  package: { memoryMb: 6144, diskMb: 10240, cpuPercent: 150, serverSlots: 2 },
  extra: { memoryMb: 0, diskMb: 0, cpuPercent: 0, serverSlots: 0 },
  used: { memoryMb: 1024, diskMb: 1024, cpuPercent: 100, servers: 1 },
  remaining: { memoryMb: 5120, diskMb: 9216, cpuPercent: 50, serverSlots: 1 },
};
beforeEach(() => {
  mock.api.servers.list.mockReset().mockResolvedValue({ items: [server] });
  mock.api.servers.updateResources.mockReset().mockResolvedValue({});
  mock.api.tenants.resources.mockReset().mockResolvedValue(resources);
  mock.refresh.mockReset().mockResolvedValue(undefined);
  mock.notify.mockReset();
});
afterEach(() => {
  document.body.innerHTML = '';
});
async function type(value: string) {
  await act(async () => {
    const input = document.querySelector('#server-resource-memoryMb')!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
function Save() {
  return document.querySelector('button[type="submit"]') as HTMLButtonElement;
}
function App() {
  return (
    <MemoryRouter initialEntries={['/server/one/resources']}>
      <Routes>
        <Route path="/server/:serverId/resources" element={<ResourcesPage />} />
      </Routes>
    </MemoryRouter>
  );
}
it('blocks excess RAM inline and permits the exact allowance including its existing RAM', async () => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  try {
    await act(async () => {
      root.render(<App />);
    });
    await type('8192');
    expect(Save().disabled).toBe(true);
    expect(document.body.textContent).toContain('Enter 6144 MiB or less.');
    expect(mock.api.servers.updateResources).not.toHaveBeenCalled();
    await type('6144');
    expect(Save().disabled).toBe(false);
    await act(async () => {
      Save().click();
    });
    expect(mock.api.servers.updateResources).toHaveBeenCalledWith('team', 'one', {
      memoryMb: 6144,
      diskMb: 1024,
      cpuPercent: 100,
    });
  } finally {
    await act(async () => {
      root.unmount();
    });
  }
});
it('rechecks current capacity before saving and preserves the entered amount when it no longer fits', async () => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  try {
    await act(async () => {
      root.render(<App />);
    });
    await type('4096');
    mock.api.tenants.resources.mockResolvedValue({
      ...resources,
      used: { ...resources.used, memoryMb: 5120 },
      remaining: { ...resources.remaining, memoryMb: 1024 },
    });
    await act(async () => {
      Save().click();
    });
    expect(mock.api.servers.updateResources).not.toHaveBeenCalled();
    expect((document.querySelector('#server-resource-memoryMb') as HTMLInputElement).value).toBe('4096');
    expect(document.body.textContent).toContain('Enter 2048 MiB or less.');
    expect(Save().disabled).toBe(true);
  } finally {
    await act(async () => {
      root.unmount();
    });
  }
});
