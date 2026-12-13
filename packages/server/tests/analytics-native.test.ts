import { describe, expect, it } from 'bun:test';
import { nativeAggregateBuckets } from '../lib/analytics/native';
import { aggregateBuckets, aggregateBucketsJs } from '../lib/analytics/store';
import { MINUTE, type MetricBucket } from '../lib/analytics/types';

const nativeAvailable = (() => {
  try {
    return Boolean(nativeAggregateBuckets);
  } catch {
    return false;
  }
})();

let seq = 0;
function bucket(at: number, over: Partial<MetricBucket> = {}): MetricBucket {
  seq += 1;
  return {
    id: `id-${seq}`,
    serverId: 'server',
    resolution: 1,
    at,
    samples: 1,
    known: 1,
    online: 1,
    cpuSum: 10,
    cpuMax: 10,
    memorySum: 1024,
    memoryMax: 1024,
    diskSum: 2048,
    diskMax: 2048,
    rxBytes: 100,
    txBytes: 50,
    networkSeconds: 60,
    rxPeak: 5,
    txPeak: 2,
    ...over,
  };
}

function makeRows(count: number, from: number, intervalMs: number): MetricBucket[] {
  const rows: MetricBucket[] = [];
  for (let i = 0; i < count; i++) {
    const at = from + Math.floor(Math.random() * 10) * intervalMs;
    rows.push(
      bucket(at, {
        cpuSum: 1 + i,
        cpuMax: 1 + i,
        samples: 1,
        known: 1,
        online: 1,
      }),
    );
  }
  return rows;
}

describe.skipIf(!nativeAvailable)('aggregateBuckets native vs TypeScript parity', () => {
  it('matches TS on empty input', () => {
    const from = 0;
    const to = 5 * MINUTE;
    const interval = MINUTE;
    const native = nativeAggregateBuckets([], from, to, interval);
    const js = aggregateBucketsJs([], from, to, interval);
    expect(native).toEqual(js);
  });

  it('matches TS on a single bucket', () => {
    const from = 0;
    const to = 3 * MINUTE;
    const interval = MINUTE;
    const rows = [bucket(0)];
    expect(nativeAggregateBuckets(rows, from, to, interval)).toEqual(aggregateBucketsJs(rows, from, to, interval));
  });

  it('matches TS on buckets merged into the same interval', () => {
    const from = 0;
    const to = 2 * MINUTE;
    const interval = MINUTE;
    const rows = [
      bucket(0, { cpuSum: 10, cpuMax: 10, memorySum: 100, rxBytes: 5, networkSeconds: 30 }),
      bucket(10_000, { cpuSum: 20, cpuMax: 20, memorySum: 150, rxBytes: 7, networkSeconds: 30 }),
      bucket(60_000, { cpuSum: 30, cpuMax: 30 }),
    ];
    expect(nativeAggregateBuckets(rows, from, to, interval)).toEqual(aggregateBucketsJs(rows, from, to, interval));
  });

  it('matches TS on a large randomized dataset', () => {
    const from = 0;
    const to = 60 * MINUTE;
    const interval = 5 * MINUTE;
    const rows = makeRows(4000, from, interval);
    expect(nativeAggregateBuckets(rows, from, to, interval)).toEqual(aggregateBucketsJs(rows, from, to, interval));
  });
});

describe('aggregateBuckets wrapper', () => {
  it('returns the same points as the pure TypeScript implementation', () => {
    const from = 0;
    const to = 10 * MINUTE;
    const interval = MINUTE;
    const rows = makeRows(500, from, interval);
    expect(aggregateBuckets(rows, from, to, interval)).toEqual(aggregateBucketsJs(rows, from, to, interval));
  });

  it('handles empty input', () => {
    const from = 0;
    const to = 4 * MINUTE;
    const interval = MINUTE;
    const points = aggregateBuckets([], from, to, interval);
    expect(points).toHaveLength(4);
    expect(points.every((p) => p.samples === 0 && p.coverage === 0 && p.cpuAvg === null)).toBe(true);
  });
});
