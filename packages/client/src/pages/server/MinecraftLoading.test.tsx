import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SoftwarePage } from './Software';
import { AddonsPage } from './Addons';
const mocks = vi.hoisted(() => ({
  software: vi.fn(),
  softwareVersions: vi.fn(),
  softwareBuilds: vi.fn(),
  addonEnvironment: vi.fn(),
  addonSearch: vi.fn(),
  addonInstalled: vi.fn(),
  addonVersions: vi.fn(),
  addonPlan: vi.fn(),
}));
const api = { servers: mocks };
vi.mock('@/api/client', () => ({ useApi: () => api }));
vi.mock('@/providers/AuthProvider', () => ({ useAuth: () => ({ token: 'token' }) }));
vi.mock('@/providers/TenantProvider', () => ({ useTenants: () => ({ selectedTenantId: 'team' }) }));
vi.mock('@/providers/RoleAccessProvider', () => ({ useRoleAccess: () => ({ can: () => true }) }));
vi.mock('@/providers/DataCacheProvider', () => ({ useDataCache: () => ({ refreshServers: vi.fn() }) }));
vi.mock('@/components/ui/Alert', () => ({ useAlert: () => ({ notify: vi.fn() }) }));
vi.mock('./ServerPageCrumb', () => ({ ServerPageCrumb: () => <nav>Server</nav> }));
vi.mock('react-router-dom', () => ({
  useParams: () => ({ serverId: 'server' }),
  useNavigate: () => vi.fn(),
  Link: ({ children }: { children: ReactNode }) => <a>{children}</a>,
}));
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}
let root: Root;
let element: HTMLDivElement;
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  element = document.createElement('div');
  document.body.append(element);
  root = createRoot(element);
});
afterEach(async () => {
  await act(async () => root.unmount());
  element.remove();
  vi.useRealTimers();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});
describe('Minecraft page loading lifecycle', () => {
  it('keeps software versions and builds in loading states until their respective requests finish', async () => {
    const overview = deferred<unknown>();
    const versions = deferred<unknown>();
    const builds = deferred<unknown>();
    mocks.software.mockReturnValue(overview.promise);
    mocks.softwareVersions.mockReturnValue(versions.promise);
    mocks.softwareBuilds.mockReturnValue(builds.promise);
    await act(async () => root.render(<SoftwarePage />));
    expect(element.querySelector('h1')?.textContent).toBe('Software');
    expect(element.textContent).toContain('Loading software…');
    const paper = {
      key: 'paper',
      label: 'Paper',
      description: 'Paper server',
      edition: 'java',
      eggId: 4,
      gameVersion: '26.3',
      build: '123',
    };
    await act(async () =>
      overview.resolve({ minecraft: true, current: paper, choices: [paper], addons: null, fingerprint: 'x' }),
    );
    expect(element.textContent).toContain('Loading Minecraft versions…');
    expect(element.textContent).toContain('Loading available builds…');
    expect(element.textContent).not.toContain('No builds available');
    await act(async () => versions.resolve({ items: ['26.3', '1.21.1'] }));
    expect(element.querySelector('#software-game-version')?.textContent).toBe('26.3');
    expect(element.textContent).toContain('Loading available builds…');
    await act(async () => builds.resolve({ items: [{ id: '123', label: 'Build 123', recommended: true }] }));
    expect(element.querySelector('#software-build')?.textContent).toContain('Build 123');
    expect(element.querySelector('[aria-busy="true"]')).toBeNull();
  });
  it('does not show empty catalog or installed states before requests finish', async () => {
    const environment = deferred<unknown>();
    const search = deferred<unknown>();
    const scan = deferred<unknown>();
    mocks.addonEnvironment.mockReturnValue(environment.promise);
    mocks.addonSearch.mockReturnValue(search.promise);
    mocks.addonInstalled.mockReturnValue(scan.promise);
    await act(async () => root.render(<AddonsPage kind="plugins" />));
    expect(element.textContent).toContain('Loading plugins…');
    await act(async () =>
      environment.resolve({
        software: { kind: 'plugins', label: 'Paper', loader: 'paper', loaders: ['paper'], gameVersion: '26.3' },
      }),
    );
    await act(async () => vi.advanceTimersByTimeAsync(1));
    expect(element.textContent).toContain('Loading compatible plugins…');
    expect(element.textContent).not.toContain('No matches found');
    const installedTab = Array.from(element.querySelectorAll('button')).find((b) => b.textContent === 'Installed')!;
    await act(async () => installedTab.click());
    expect(element.textContent).toContain('Matching your JARs to the catalog…');
    expect(element.textContent).not.toContain('No plugins installed yet');
    await act(async () => {
      search.resolve({ items: [], total: 0 });
      scan.resolve({ items: [], complete: true });
    });
    expect(element.textContent).toContain('No plugins installed yet');
    expect(element.querySelector('[aria-busy="true"]')).toBeNull();
  });
  it('replaces loading placeholders with a useful error when the overview fails', async () => {
    mocks.software.mockRejectedValue(new Error('Node unavailable'));
    await act(async () => root.render(<SoftwarePage />));
    expect(element.textContent).toContain('Could not load server software');
    expect(element.textContent).toContain('Node unavailable');
    expect(element.querySelector('[aria-busy="true"]')).toBeNull();
  });
});
