import { dlopen, ptr, type FFIType } from 'bun:ffi';
import path from 'node:path';
import type { AnalyticsPoint, MetricBucket } from './types';

/**
 * Native (Rust) analytics aggregation via `bun:ffi`.
 *
 * The library ships as a cdylib built from `packages/server/native/analytics`.
 * If the library is not present (e.g. on a platform where it hasn't been
 * compiled), this module returns `undefined` and the TypeScript fallback in
 * `store.ts` is used instead. This keeps analytics fully functional without the
 * native dependency.
 */

const COLS = 15;
const OUT_CAP = 512 * 1024;

type NativeLib =
  | {
      symbols: {
        aggregate_buckets: (
          data: unknown,
          rows: number,
          from: number,
          to: number,
          intervalMs: number,
          out: unknown,
          outCap: number,
        ) => number;
      };
    }
  | undefined;

let cached: NativeLib;
let tried = false;

function candidatePaths(): string[] {
  const dir = import.meta.dir;
  const choices = [
    path.join(dir, '../../native/analytics/target/release/libaltare_analytics.so'),
    path.join(dir, '../../native/analytics/target/release/libaltare_analytics.dylib'),
    path.join(dir, '../../native/lib/libaltare_analytics.so'),
    path.join(dir, '../../native/lib/libaltare_analytics.dylib'),
    path.join(dir, '../../native/analytics/target/release/altare_analytics.dll'),
    path.join(dir, '../../native/lib/altare_analytics.dll'),
  ];
  return choices;
}

function load(): NativeLib {
  if (tried) return cached;
  tried = true;
  for (const file of candidatePaths()) {
    try {
      const lib = dlopen(file, {
        aggregate_buckets: {
          args: ['ptr', 'u64', 'f64', 'f64', 'f64', 'ptr', 'u64'] as unknown as FFIType[],
          returns: 'u64' as unknown as FFIType,
        },
      });
      cached = lib as unknown as NativeLib;
      return cached;
    } catch {
      // try next candidate
    }
  }
  cached = undefined;
  return cached;
}

function rowIndices(
  r: MetricBucket,
): [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
] {
  return [
    Number(r.at),
    Number(r.samples),
    Number(r.known),
    Number(r.online),
    Number(r.cpuSum),
    Number(r.cpuMax),
    Number(r.memorySum),
    Number(r.memoryMax),
    Number(r.diskSum),
    Number(r.diskMax),
    Number(r.rxBytes),
    Number(r.txBytes),
    Number(r.networkSeconds),
    Number(r.rxPeak),
    Number(r.txPeak),
  ];
}

/**
 * Aggregates buckets using the native Rust implementation.
 * Returns the analytics points, or `undefined` when the native library is
 * unavailable (callers should fall back to the TypeScript implementation).
 */
export function nativeAggregateBuckets(
  rows: MetricBucket[],
  from: number,
  to: number,
  intervalMs: number,
): AnalyticsPoint[] | undefined {
  const lib = load();
  if (!lib) return undefined;

  // Zero-length typed arrays cannot be converted to an FFI pointer; mirror the
  // empty result shape from the TypeScript implementation instead.
  if (rows.length === 0) {
    const points: AnalyticsPoint[] = [];
    for (let at = from; at < to; at += intervalMs) {
      points.push({
        at,
        samples: 0,
        known: 0,
        coverage: 0,
        online: 0,
        cpuAvg: null,
        cpuMax: null,
        memoryAvg: null,
        memoryMax: null,
        diskAvg: null,
        diskMax: null,
        rxRate: null,
        txRate: null,
        networkSeconds: 0,
        rxBytes: 0,
        txBytes: 0,
        rxPeak: null,
        txPeak: null,
      });
    }
    return points;
  }

  try {
    const data = new Float64Array(rows.length * COLS);
    rows.forEach((r, i) => {
      const idx = rowIndices(r);
      const o = i * COLS;
      for (let c = 0; c < COLS; c++) data[o + c] = idx[c];
    });

    const out = new Uint8Array(OUT_CAP);
    const writtenRaw = lib.symbols.aggregate_buckets(
      ptr(data),
      rows.length,
      from,
      to,
      intervalMs,
      ptr(out),
      out.length,
    );
    const written = Number(writtenRaw);
    if (written === 0 || written > out.length || !Number.isFinite(written)) return undefined;
    const text = new TextDecoder().decode(out.subarray(0, written));
    const parsed = JSON.parse(text) as AnalyticsPoint[];
    return parsed;
  } catch {
    return undefined;
  }
}
