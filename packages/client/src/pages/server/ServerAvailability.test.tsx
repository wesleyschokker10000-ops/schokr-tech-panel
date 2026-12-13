import { MemoryRouter } from 'react-router-dom';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ServerAvailability } from './ServerAvailability';

const mocks = vi.hoisted(() => ({
  lifecycle: vi.fn(),
  refreshServerDetails: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('./TransferRecovery', () => ({ TransferRecovery: () => <div>Transfer recovery controls</div> }));
const api = { servers: { lifecycle: mocks.lifecycle } };
vi.mock('@/providers/AuthProvider', () => ({ useAuth: () => ({ token: 'token' }) }));
vi.mock('@/api/client', () => ({ useApi: () => api }));
vi.mock('@/providers/DataCacheProvider', () => ({
  useDataCache: () => ({ refreshServerDetails: mocks.refreshServerDetails }),
}));
let root: Root;
let element: HTMLDivElement;
let mounts: number;
function Page() {
  mounts++;
  return <div>Server controls</div>;
}
async function mount() {
  await act(async () => {
    root.render(
      <MemoryRouter>
        <ServerAvailability tenantId="team" serverId="server">
          <Page />
        </ServerAvailability>
      </MemoryRouter>,
    );
  });
}
beforeEach(() => {
  vi.useFakeTimers();
  mounts = 0;
  element = document.createElement('div');
  document.body.append(element);
  root = createRoot(element);
});
afterEach(async () => {
  await act(async () => root.unmount());
  element.remove();
  vi.useRealTimers();
  vi.clearAllMocks();
});
describe('server availability', () => {
  it.each(['transferring', 'installing'] as const)(
    'holds unavailable pages during %s and restores them automatically',
    async (kind) => {
      mocks.lifecycle
        .mockResolvedValueOnce({
          status: null,
          transferring: kind === 'transferring',
          installing: kind === 'installing',
        })
        .mockResolvedValue({ status: null, transferring: false, installing: false });
      await mount();
      expect(element.textContent).toContain(`Your server is ${kind}`);
      expect(mounts).toBe(0);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5000);
      });
      expect(element.textContent).toContain('Server controls');
      expect(mocks.refreshServerDetails).toHaveBeenCalledWith('team', 'server');
    },
  );

  it('rechecks when an action reports a conflict, and ignores other servers', async () => {
    mocks.lifecycle
      .mockResolvedValueOnce({ status: null, transferring: false, installing: false })
      .mockResolvedValue({ status: null, transferring: true, installing: false });
    await mount();
    await act(async () => {
      window.dispatchEvent(
        new CustomEvent('server-lifecycle-change', { detail: { path: 'api/tenants/team/servers/other/power' } }),
      );
    });
    expect(mocks.lifecycle).toHaveBeenCalledTimes(1);
    await act(async () => {
      window.dispatchEvent(
        new CustomEvent('server-lifecycle-change', { detail: { path: 'api/tenants/team/servers/server/power' } }),
      );
    });
    expect(element.textContent).toContain('Your server is transferring');
    expect(element.textContent).not.toContain('Server controls');
  });

  it('does not treat an unavailable panel as a ready server', async () => {
    mocks.lifecycle
      .mockRejectedValueOnce(new Error('Unavailable'))
      .mockResolvedValue({ status: null, transferring: false, installing: false });
    await mount();
    expect(element.textContent).toContain('Unable to check server availability');
    expect(mounts).toBe(0);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(element.textContent).toContain('Server controls');
  });
});
