// @vitest-environment jsdom
import { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CreateServerWizard } from './CreateServerWizard';
import type { TenantResources } from '@/api/types';
const mock = vi.hoisted(() => ({
  api: {
    core: { nodes: vi.fn().mockResolvedValue({ items: [] }) },
    billing: { entitlements: vi.fn().mockResolvedValue({ plus: false }) },
  },
  refresh: vi.fn(),
  submit: vi.fn(),
}));
vi.mock('@/providers/AuthProvider', () => ({ useAuth: () => ({ token: 'test' }) }));
vi.mock('@/providers/TenantProvider', () => ({ useTenants: () => ({ selectedTenantId: 'team', tenants: [] }) }));
vi.mock('@/api/client', () => ({ useApi: () => mock.api }));
const resources: TenantResources = {
  package: { memoryMb: 6144, diskMb: 10240, cpuPercent: 150, serverSlots: 2 },
  extra: { memoryMb: 0, diskMb: 0, cpuPercent: 0, serverSlots: 0 },
  used: { memoryMb: 0, diskMb: 0, cpuPercent: 0, servers: 0 },
  remaining: { memoryMb: 6144, diskMb: 10240, cpuPercent: 150, serverSlots: 2 },
};
const initialData = {
  name: 'Survival',
  eggId: '1',
  location: 'th-bkk',
  memoryMb: '6144',
  diskMb: '10240',
  cpuPercent: '150',
};
function Harness() {
  const [available, setAvailable] = useState(resources);
  return (
    <CreateServerWizard
      open
      onClose={() => {}}
      onSubmit={mock.submit}
      resources={available}
      onRefreshResources={async () => {
        const next = await mock.refresh();
        setAvailable(next);
        return next;
      }}
      eggs={[{ eggId: 1, name: 'Paper', dockerImage: 'java' }]}
      locations={[{ slug: 'th-bkk', name: 'Bangkok, Thailand' }]}
      locationOptions={[{ value: 'th-bkk', label: 'Bangkok, Thailand' }]}
      initialData={initialData}
    />
  );
}
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  mock.refresh.mockReset().mockResolvedValue(resources);
  mock.submit.mockReset().mockResolvedValue(undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});
async function click(text: string) {
  const button = [...document.querySelectorAll('button')].find((b) => b.textContent?.startsWith(text))!;
  await act(async () => {
    button.click();
  });
}
async function type(value: string) {
  await act(async () => {
    const input = document.querySelector('#wizard-memoryMb')!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
it('shows over-limit feedback before Review and only advances after correcting the amount', async () => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  try {
    await act(async () => {
      root.render(<Harness />);
    });
    await click('Next');
    await click('Next');
    await type('8192');
    expect(document.querySelector('#wizard-memoryMb')?.getAttribute('aria-invalid')).toBe('true');
    expect(document.body.textContent).toContain('Enter 6144 MiB or less.');
    expect([...document.querySelectorAll('button')].find((b) => b.textContent?.startsWith('Next'))?.disabled).toBe(
      true,
    );
    expect(mock.submit).not.toHaveBeenCalled();
    await type('4096');
    await click('Next');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600);
    });
    expect(mock.refresh).toHaveBeenCalledOnce();
    expect(document.querySelector('#wizard-memoryMb')).toBeNull();
    await click('Create server');
    expect(mock.submit).toHaveBeenCalledWith({ ...initialData, memoryMb: '4096' });
  } finally {
    await act(async () => {
      root.unmount();
    });
  }
});
it('stays on Resources when team capacity changes during the pre-review check', async () => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  mock.refresh.mockResolvedValue({
    ...resources,
    used: { ...resources.used, memoryMb: 4096 },
    remaining: { ...resources.remaining, memoryMb: 2048 },
  });
  try {
    await act(async () => {
      root.render(<Harness />);
    });
    await click('Next');
    await click('Next');
    await click('Next');
    expect(document.querySelector('#wizard-memoryMb')).not.toBeNull();
    expect(document.body.textContent).toContain('Enter 2048 MiB or less.');
    expect(document.body.textContent).toContain('Available resources have changed.');
    expect(mock.submit).not.toHaveBeenCalled();
  } finally {
    await act(async () => {
      root.unmount();
    });
  }
});
