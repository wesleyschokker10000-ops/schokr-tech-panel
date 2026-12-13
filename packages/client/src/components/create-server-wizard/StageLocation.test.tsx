// @vitest-environment jsdom
import { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { StageLocation } from './StageLocation';

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

it('filters country cards with shared tabs and keeps the selected country in the active region', async () => {
  const options = [
    { value: '', label: 'Select a location' },
    { value: 'th-bkk', label: 'Bangkok, Thailand' },
    { value: 'us-lax', label: 'Los Angeles, United States' },
    { value: 'us-iad', label: 'Ashburn, United States' },
    { value: 'kg-bsz', label: 'Bishkek, Kyrgyzstan' },
    { value: 'ro-buh', label: 'Bucharest, Romania' },
    { value: 'ch-zrh', label: 'Zurich, Switzerland' },
    { value: 'de-fra', label: 'Frankfurt, Germany', disabled: true },
  ];
  function Harness() {
    const [formData, setFormData] = useState({
      name: '',
      eggId: '1',
      location: 'th-bkk',
      memoryMb: '1024',
      diskMb: '2048',
      cpuPercent: '100',
    });
    return (
      <>
        <output>{formData.location}</output>
        <StageLocation
          formData={formData}
          setFormData={setFormData}
          locationOptions={options}
          selectedLocation={undefined}
          isLoadingNodes={false}
          nodes={[]}
          nodeStats={{}}
          loadingStats={{}}
          fetchNodeStats={async () => {}}
        />
      </>
    );
  }
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  try {
    await act(async () => {
      root.render(<Harness />);
    });
    expect(
      [...container.querySelectorAll<HTMLInputElement>('[role="radiogroup"] input')].map((input) => input.value),
    ).toEqual(['us-lax', 'us-iad', 'ro-buh', 'ch-zrh', 'th-bkk', 'kg-bsz']);
    expect(container.textContent).toContain('Thailand');
    expect(container.textContent).toContain('Romania');
    expect(
      Array.from(container.querySelectorAll('[role="radiogroup"] img'))
        .map((image) => image.getAttribute('src'))
        .toSorted((a, b) => (a ?? '').localeCompare(b ?? '')),
    ).toEqual([
      '/flags/nucleo/ch.svg',
      '/flags/nucleo/kg.svg',
      '/flags/nucleo/ro.svg',
      '/flags/nucleo/th.svg',
      '/flags/nucleo/us.svg',
      '/flags/nucleo/us.svg',
    ]);
    expect(container.querySelector('button')?.textContent).toBe('All locations');
    expect(container.querySelector('button')?.getAttribute('data-state')).toBe('active');
    const tab = (text: string) =>
      [...container.querySelectorAll('button')].find((button) => button.textContent === text)!;
    await act(async () => {
      tab('North America').click();
    });
    expect(container.querySelector('output')?.textContent).toBe('us-lax');
    expect(container.querySelectorAll('[role="radiogroup"] input')).toHaveLength(2);
    expect(container.textContent).not.toContain('Thailand');
    await act(async () => {
      tab('Europe').click();
    });
    expect(container.textContent).toContain('Romania');
    expect(container.textContent).not.toContain('Thailand');
    expect(container.textContent).not.toContain('Germany');
    expect(container.querySelector('output')?.textContent).toBe('ro-buh');
    await act(async () => {
      (container.querySelector('input[value="ch-zrh"]') as HTMLInputElement).click();
    });
    expect(container.querySelector('output')?.textContent).toBe('ch-zrh');
    await act(async () => {
      tab('All locations').click();
    });
    expect(container.querySelector('output')?.textContent).toBe('ch-zrh');
    expect(container.querySelectorAll('[role="radiogroup"] input')).toHaveLength(6);
    await act(async () => {
      tab('Asia Pacific').click();
    });
    expect(container.querySelector('output')?.textContent).toBe('th-bkk');
  } finally {
    await act(async () => {
      root.unmount();
    });
  }
});
