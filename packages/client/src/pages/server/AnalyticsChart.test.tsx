import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AnalyticsChart } from './AnalyticsChart';
import { csvForPoints } from './analyticsHelpers';
import type { AnalyticsPoint, AnalyticsResponse } from '@/api/types';
const point = (at: number, cpu: number | null, known: number): AnalyticsPoint => ({
  at,
  samples: known,
  known,
  coverage: known ? 1 : 0,
  online: known,
  cpuAvg: cpu,
  cpuMax: cpu == null ? null : cpu + 10,
  memoryAvg: 1024,
  memoryMax: 2048,
  diskAvg: 4096,
  diskMax: 4096,
  rxRate: 10,
  txRate: 5,
  rxBytes: 600,
  txBytes: 300,
  rxPeak: 15,
  txPeak: 9,
  networkSeconds: 60,
});
export const analyticsFixture: AnalyticsResponse = {
  from: 0,
  to: 180000,
  intervalMs: 60000,
  resolutionMinutes: 1,
  firstCollectedAt: 0,
  lastCollectedAt: 120000,
  points: [point(0, 10, 3), point(60000, null, 0), point(120000, 30, 1)],
  periods: [],
  limits: { memoryMb: 2048, diskMb: 4096, cpuPercent: 100 },
  summary: { onlineMs: 60000, offlineMs: 0, unknownMs: 120000, otherMs: 0, uptimePercent: 100, coveragePercent: 33.3 },
};
let root: Root;
let element: HTMLDivElement;
beforeEach(() => {
  element = document.createElement('div');
  document.body.append(element);
  root = createRoot(element);
});
afterEach(async () => {
  await act(async () => root.unmount());
  element.remove();
});
describe('historical charts', () => {
  it('weights averages by recorded samples and keeps missing intervals as gaps', async () => {
    await act(async () =>
      root.render(<AnalyticsChart title="CPU" data={analyticsFixture} metric="cpu" statistic="average" showOffline />),
    );
    expect(element.querySelector('.text-2xl')?.textContent).toBe('15.0%');
    expect(element.querySelectorAll('path[stroke="var(--color-brand)"]')).toHaveLength(2);
    expect(element.querySelector('svg circle')).toBeNull();
    expect(element.querySelector('span.bg-brand')).not.toBeNull();
  });
  it('allows keyboard inspection of a missing interval without inventing a zero', async () => {
    await act(async () =>
      root.render(<AnalyticsChart title="CPU" data={analyticsFixture} metric="cpu" statistic="average" showOffline />),
    );
    await act(async () =>
      element.querySelector('svg')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true })),
    );
    expect(element.querySelector('.text-2xl')?.textContent).toBe('—');
    expect(element.textContent).toContain('No recorded data');
  });
  it('exports raw units, UTC timestamps and empty fields for missing samples', () => {
    const rows = csvForPoints(analyticsFixture.points).split('\r\n');
    expect(rows[0]).toContain('cpu_average_percent');
    expect(rows[1]).toContain('1970-01-01T00:00:00.000Z');
    expect(rows[2]).toContain(',0,0,,,');
    expect(rows[2]).not.toContain('null');
  });
});
