import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { HomePage } from './HomePage';
import { resetPlusIntro } from '@/utils/plusIntro';

const { entitlements } = vi.hoisted(() => ({ entitlements: vi.fn() }));

vi.mock('@/providers/AuthProvider', () => ({
  useAuth: () => ({ user: { username: 'Ada' }, token: 'token' }),
}));
vi.mock('@/providers/TenantProvider', () => ({
  useTenants: () => ({ selectedTenantId: 'team-1' }),
}));
vi.mock('@/providers/DataCacheProvider', () => ({
  useDataCache: () => ({ cache: { servers: {} } }),
}));
vi.mock('@/hooks/useRecentPages', () => ({ useRecentPages: () => ({ recent: [] }) }));
vi.mock('@/providers/AppProvider', () => ({
  useProduct: () => ({ profile: 'heliactyl', branding: { name: 'Heliactyl Next' }, features: {} }),
}));
vi.mock('@/api/client', () => ({ useApi: () => ({ billing: { entitlements } }) }));
vi.mock('@/components/PlusUpgrade', () => ({
  PlusUpgrade: ({ open }: { open: boolean }) => <div data-testid="plus-intro" data-open={String(open)} />,
}));
vi.mock('./HomeSearch', () => ({ default: () => null }));
vi.mock('./ShortcutColumn', () => ({
  HomeColumn: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  ServerListRow: () => null,
  RecentListRow: () => null,
}));

let root: Root | undefined;

async function render() {
  const container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  await act(async () => {
    root!.render(<HomePage />);
  });
  await act(async () => {
    await Promise.resolve();
  });
  return container;
}

beforeEach(() => {
  localStorage.clear();
  entitlements.mockReset();
  entitlements.mockResolvedValue({ plus: false });
});

afterEach(async () => {
  await act(async () => {
    root?.unmount();
  });
  root = undefined;
  document.body.innerHTML = '';
});

it('shows the Plus introduction once on the dashboard', async () => {
  const first = await render();
  expect(first.querySelector('[data-testid=plus-intro]')?.getAttribute('data-open')).toBe('true');

  await act(async () => {
    root?.unmount();
  });
  document.body.innerHTML = '';
  const second = await render();
  expect(second.querySelector('[data-testid=plus-intro]')?.getAttribute('data-open')).toBe('false');
});

it('shows it again after logging back in', async () => {
  await render();
  resetPlusIntro();
  await act(async () => {
    root?.unmount();
  });
  document.body.innerHTML = '';
  const container = await render();
  expect(container.querySelector('[data-testid=plus-intro]')?.getAttribute('data-open')).toBe('true');
});

it('does not promote Plus to a team that already has it', async () => {
  entitlements.mockResolvedValue({ plus: true });
  const container = await render();
  expect(container.querySelector('[data-testid=plus-intro]')?.getAttribute('data-open')).toBe('false');
  expect(localStorage.getItem('ph_plus_intro_seen')).toBeNull();
});
