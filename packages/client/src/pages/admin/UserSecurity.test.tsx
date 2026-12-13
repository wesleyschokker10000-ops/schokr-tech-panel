import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { UserSecurity } from './UserSecurity';
const mocks = vi.hoisted(() => ({
  api: { admin: { userSecurity: vi.fn(), resetPassword: vi.fn(), revokeUserSessions: vi.fn(), addUserNote: vi.fn() } },
  notify: vi.fn(),
}));
vi.mock('@/api/client', () => ({ useApi: () => mocks.api }));
vi.mock('@/providers/AuthProvider', () => ({ useAuth: () => ({ token: 'staff', user: { id: 'staff' } }) }));
vi.mock('@/components/ui/Alert', () => ({ useAlert: () => ({ notify: mocks.notify }) }));
let root: Root;
afterEach(async () => {
  await act(async () => root?.unmount());
  document.body.innerHTML = '';
  vi.clearAllMocks();
});
async function render(id = 'customer') {
  mocks.api.admin.userSecurity.mockResolvedValue({
    identity: { id, discordId: '123', hasPassword: true, googleLinked: false },
    totalSessions: 0,
    sessions: [],
    notes: [
      { id: 'note', body: '<script>private note</script>', createdAt: new Date().toISOString(), author: 'Staff' },
    ],
  });
  const element = document.createElement('div');
  document.body.append(element);
  root = createRoot(element);
  await act(async () => root.render(<UserSecurity id={id} />));
}
async function input(id: string, value: string) {
  const el = document.querySelector<HTMLInputElement>(id)!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
it('shows private notes as text and protects the current staff account from support password resets', async () => {
  await render('staff');
  expect(document.querySelector('#admin-new-password')).toBeNull();
  expect(document.body.textContent).toContain('Change your own password in Account settings.');
  expect(document.body.textContent).toContain('<script>private note</script>');
  expect(document.querySelector('script')).toBeNull();
});
it('validates matching reset passwords before making a request', async () => {
  await render();
  await input('#admin-new-password', 'NewPassword123!');
  await input('#admin-confirm-password', 'DifferentPassword123!');
  const confirmation = document.querySelector<HTMLInputElement>('#admin-confirm-password')!;
  expect(confirmation.checkValidity()).toBe(false);
  expect(confirmation.validationMessage).toBe('Passwords do not match.');
  expect(mocks.api.admin.resetPassword).not.toHaveBeenCalled();
  await input('#admin-confirm-password', 'NewPassword123!');
  expect(confirmation.checkValidity()).toBe(true);
});
