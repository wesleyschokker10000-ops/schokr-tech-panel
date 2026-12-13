import { describe, expect, it } from 'vitest';
import { addResourceSample } from './resourceHistory';
import type { ServerStats } from './types';
const stats: ServerStats = {
  memory_bytes: 1024,
  memory_limit_bytes: 2048,
  cpu_absolute: 45,
  disk_bytes: 4096,
  state: 'running',
  network: { rx_bytes: 1000, tx_bytes: 2000 },
};
describe('resource chart history', () => {
  it('uses elapsed time for network rates rather than displaying cumulative traffic as a rate', () => {
    const first = addResourceSample([], stats, 1000);
    expect(first[0].rx).toBeNull();
    const next = addResourceSample(first, { ...stats, network: { rx_bytes: 3000, tx_bytes: 3000 } }, 3000);
    expect(next[1]).toMatchObject({ rx: 1000, tx: 500, cpu: 45, memory: 1024, disk: 4096 });
  });
  it('does not graph negative spikes after container counter resets', () => {
    const next = addResourceSample(
      addResourceSample([], stats, 1000),
      { ...stats, network: { rx_bytes: 10, tx_bytes: 20 } },
      2000,
    );
    expect(next[1].rx).toBeNull();
    expect(next[1].tx).toBeNull();
  });
  it('keeps history bounded and rejects non-monotonic timestamps and invalid measurements', () => {
    let samples = addResourceSample([], stats, 1000);
    expect(addResourceSample(samples, stats, 1000)).toBe(samples);
    for (let i = 2; i <= 70; i++) samples = addResourceSample(samples, stats, i * 1000);
    expect(samples).toHaveLength(60);
    expect(samples[0].time).toBe(11000);
    expect(addResourceSample(samples, { ...stats, cpu_absolute: NaN }, 71000).at(-1)?.cpu).toBe(0);
  });
});
