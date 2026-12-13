import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TransferRecovery } from './TransferRecovery';
const mocks = vi.hoisted(() => ({
  cancel: vi.fn().mockResolvedValue({}),
  delete: vi.fn().mockResolvedValue({}),
  refreshServers: vi.fn().mockResolvedValue(undefined),
  refresh: vi.fn(),
  navigate: vi.fn(),
  owner: true,
  canDelete: true,
}));
const api = { servers: { cancelTransfer: mocks.cancel, delete: mocks.delete } };
vi.mock('@/providers/AuthProvider', () => ({ useAuth: () => ({ token: 'token' }) }));
vi.mock('@/api/client', () => ({ useApi: () => api }));
vi.mock('@/providers/DataCacheProvider', () => ({ useDataCache: () => ({ refreshServers: mocks.refreshServers }) }));
vi.mock('@/providers/RoleAccessProvider', () => ({
  useRoleAccess: () => ({
    access: { role: mocks.owner ? 'owner' : 'member' },
    can: (permission: string) => (permission === 'servers:delete' ? mocks.canDelete : true),
  }),
}));
vi.mock('react-router-dom', () => ({ useNavigate: () => mocks.navigate }));
vi.mock('@/hooks/useSSE', () => ({ useSSE: () => ({}) }));
let root: Root;
let element: HTMLDivElement;
async function mount() {
  await act(async () => root.render(<TransferRecovery tenantId="team" serverId="server" onRefresh={mocks.refresh} />));
}
async function click(label: string) {
  const button = Array.from(document.querySelectorAll('button')).find((node) =>
    node.textContent?.trim().startsWith(label),
  );
  expect(button).toBeTruthy();
  await act(async () => button!.click());
}
beforeEach(() => {
  mocks.owner = true;
  mocks.canDelete = true;
  element = document.createElement('div');
  document.body.append(element);
  root = createRoot(element);
});
afterEach(async () => {
  await act(async () => root.unmount());
  element.remove();
  vi.clearAllMocks();
});
describe('transfer recovery controls', () => {
  it('requires explicit confirmation before cancelling and keeps the server intact', async () => {
    await mount();
    await click('Cancel transfer');
    expect(mocks.cancel).not.toHaveBeenCalled();
    const confirm = document.querySelector('[role="dialog"]')!;
    const button = Array.from(confirm.querySelectorAll('button')).find((node) =>
      node.textContent?.trim().startsWith('Cancel transfer'),
    )!;
    await act(async () => button.click());
    expect(mocks.cancel).toHaveBeenCalledWith('team', 'server');
    expect(mocks.delete).not.toHaveBeenCalled();
    expect(mocks.refresh).toHaveBeenCalled();
    expect(element.textContent).toContain('Cancellation requested');
  });
  it('requires a separate permanent-delete confirmation', async () => {
    await mount();
    await click('Delete server');
    expect(mocks.delete).not.toHaveBeenCalled();
    await click('Delete permanently');
    expect(mocks.delete).toHaveBeenCalledWith('team', 'server');
    expect(mocks.refreshServers).toHaveBeenCalledWith('team');
    expect(mocks.navigate).toHaveBeenCalledWith('/servers');
  });
  it('hides recovery controls from members without the required access', async () => {
    mocks.owner = false;
    mocks.canDelete = false;
    await mount();
    expect(element.textContent).not.toContain('Cancel transfer');
    expect(element.textContent).not.toContain('Delete server');
  });
});
