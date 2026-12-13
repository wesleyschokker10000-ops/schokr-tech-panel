import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AdminProvider, useAdminAccess } from './AdminProvider';
const mocks = vi.hoisted(() => ({
  auth: { token: 'token', user: null as null | { id: string; isAdmin: boolean }, isLoading: true },
  access: vi.fn(),
}));
const api = { admin: { access: mocks.access } };
vi.mock('./AuthProvider', () => ({ useAuth: () => mocks.auth }));
vi.mock('@/api/client', () => ({ useApi: () => api }));
let root: Root;
let element: HTMLDivElement;
function Probe() {
  const access = useAdminAccess();
  return <p>{access.loading ? 'checking' : access.allowed ? 'allowed' : 'denied'}</p>;
}
async function render() {
  await act(async () =>
    root.render(
      <AdminProvider>
        <Probe />
      </AdminProvider>,
    ),
  );
}
beforeEach(() => {
  element = document.createElement('div');
  document.body.append(element);
  root = createRoot(element);
  mocks.auth = { token: 'token', user: null, isLoading: true };
  mocks.access.mockReset();
});
afterEach(async () => {
  await act(async () => root.unmount());
  element.remove();
});
it('holds direct admin navigation until both authentication and panel verification finish', async () => {
  await render();
  expect(element.textContent).toBe('checking');
  let resolve!: (value: { allowed: boolean }) => void;
  mocks.access.mockReturnValue(
    new Promise((r) => {
      resolve = r;
    }),
  );
  mocks.auth = { token: 'token', user: { id: 'admin', isAdmin: true }, isLoading: false };
  await render();
  expect(element.textContent).toBe('checking');
  await act(async () => resolve({ allowed: true }));
  expect(element.textContent).toBe('allowed');
});
it('ignores a stale grant after switching to another account', async () => {
  let resolve!: (value: { allowed: boolean }) => void;
  mocks.access.mockReturnValue(
    new Promise((r) => {
      resolve = r;
    }),
  );
  mocks.auth = { token: 'token', user: { id: 'admin', isAdmin: true }, isLoading: false };
  await render();
  mocks.auth = { token: 'other-token', user: { id: 'regular', isAdmin: false }, isLoading: false };
  await render();
  await act(async () => resolve({ allowed: true }));
  expect(element.textContent).toBe('denied');
});
it('fails closed on verification failure and rechecks on focus', async () => {
  mocks.access.mockResolvedValueOnce({ allowed: true }).mockRejectedValue(new Error('Panel unavailable'));
  mocks.auth = { token: 'token', user: { id: 'admin', isAdmin: true }, isLoading: false };
  await render();
  expect(element.textContent).toBe('allowed');
  await act(async () => window.dispatchEvent(new Event('focus')));
  expect(element.textContent).toBe('denied');
});
