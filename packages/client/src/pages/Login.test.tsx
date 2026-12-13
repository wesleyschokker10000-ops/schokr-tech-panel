import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import LoginPage from './Login';

vi.mock('@/providers/AuthProvider', () => ({
  useAuth: () => ({ isAuthenticated: false, isLoading: false, login: vi.fn(), register: vi.fn() }),
}));
vi.mock('@/providers/AppProvider', () => ({
  useApp: () => ({ config: { cap: { enabled: false } } }),
  useProduct: () => ({ profile: 'practice-hub', branding: { name: 'Praktijk-Hub ICT' }, features: {} }),
}));
vi.mock('@/components/ui/Alert', () => ({ useAlert: () => ({ notify: vi.fn() }) }));
let root: Root | undefined;
afterEach(async () => {
  await act(async () => {
    root?.unmount();
  });
  document.body.innerHTML = '';
});

it('keeps the real login form synchronized with direct navigation, Back, and Forward', async () => {
  const router = createMemoryRouter(
    [
      { path: '/login', element: <LoginPage /> },
      { path: '/register', element: <LoginPage /> },
    ],
    { initialEntries: ['/login'] },
  );
  const container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  await act(async () => {
    root!.render(<RouterProvider router={router} />);
  });
  const heading = () => container.querySelector('h1')!.textContent;
  expect(heading()).toBe('Log in to Praktijk-Hub ICT');
  await act(async () => {
    await router.navigate('/register');
  });
  expect(heading()).toBe('Create your Praktijk-Hub ICT account');
  expect(container.querySelector('input[type=email]')).not.toBeNull();
  await act(async () => {
    await router.navigate(-1);
  });
  expect(heading()).toBe('Log in to Praktijk-Hub ICT');
  await act(async () => {
    await router.navigate(1);
  });
  expect(heading()).toBe('Create your Praktijk-Hub ICT account');
});
it('preserves referral and return paths when switching forms', async () => {
  const router = createMemoryRouter(
    [
      { path: '/login', element: <LoginPage /> },
      { path: '/register', element: <LoginPage /> },
    ],
    { initialEntries: ['/login?from=%2Fdashboard&ref=INVITE'] },
  );
  const container = document.createElement('div');
  root = createRoot(container);
  await act(async () => {
    root!.render(<RouterProvider router={router} />);
  });
  const toggle = Array.from(container.querySelectorAll('button')).find(
    (button) => button.textContent === 'Create one',
  )!;
  await act(async () => {
    toggle.click();
  });
  expect(router.state.location.pathname).toBe('/register');
  expect(new URLSearchParams(router.state.location.search).get('ref')).toBe('INVITE');
  expect(new URLSearchParams(router.state.location.search).get('from')).toBe('/dashboard');
  expect(container.querySelector('h1')!.textContent).toBe('Create your Praktijk-Hub ICT account');
});
