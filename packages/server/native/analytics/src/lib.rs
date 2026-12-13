//! Nexus-Schokr analytics aggregation — Rust port of `aggregateBuckets` from
//! `packages/server/lib/analytics/store.ts`.
//!
//! Exposed to Bun via `bun:ffi` as a cdylib. The input is a flat `Float64Array`
//! of metric rows (15 columns per row) and the output is a JSON string of
//! `AnalyticsPoint` objects (small: at most a few hundred points).
//!
//! The numeric semantics must mirror the TypeScript implementation exactly;
//! parity is enforced by tests in `store.test.ts`.

use std::ffi::c_void;
use std::slice;

/// Number of f64 columns per input metric row.
const COLS: usize = 15;

// Column indices — must match `MetricBucket` numeric field order in TS.
const C_AT: usize = 0;
const C_SAMPLES: usize = 1;
const C_KNOWN: usize = 2;
const C_ONLINE: usize = 3;
const C_CPUSUM: usize = 4;
const C_CPUMAX: usize = 5;
const C_MEMSUM: usize = 6;
const C_MEMMAX: usize = 7;
const C_DISKSUM: usize = 8;
const C_DISKMAX: usize = 9;
const C_RXBYTES: usize = 10;
const C_TXBYTES: usize = 11;
const C_NETSEC: usize = 12;
const C_RXPEAK: usize = 13;
const C_TXPEAK: usize = 14;

const MINUTE: f64 = 60_000.0;

#[derive(Clone, Copy)]
struct Bucket {
    at: f64,
    samples: f64,
    known: f64,
    online: f64,
    cpu_sum: f64,
    cpu_max: f64,
    mem_sum: f64,
    mem_max: f64,
    disk_sum: f64,
    disk_max: f64,
    rx_bytes: f64,
    tx_bytes: f64,
    net_sec: f64,
    rx_peak: f64,
    tx_peak: f64,
}

impl Bucket {
    fn from_row(row: &[f64]) -> Self {
        Bucket {
            at: row[C_AT],
            samples: row[C_SAMPLES],
            known: row[C_KNOWN],
            online: row[C_ONLINE],
            cpu_sum: row[C_CPUSUM],
            cpu_max: row[C_CPUMAX],
            mem_sum: row[C_MEMSUM],
            mem_max: row[C_MEMMAX],
            disk_sum: row[C_DISKSUM],
            disk_max: row[C_DISKMAX],
            rx_bytes: row[C_RXBYTES],
            tx_bytes: row[C_TXBYTES],
            net_sec: row[C_NETSEC],
            rx_peak: row[C_RXPEAK],
            tx_peak: row[C_TXPEAK],
        }
    }

    fn merge(&mut self, row: &[f64]) {
        self.samples += row[C_SAMPLES];
        self.known += row[C_KNOWN];
        self.online += row[C_ONLINE];
        self.cpu_sum += row[C_CPUSUM];
        self.mem_sum += row[C_MEMSUM];
        self.disk_sum += row[C_DISKSUM];
        self.rx_bytes += row[C_RXBYTES];
        self.tx_bytes += row[C_TXBYTES];
        self.net_sec += row[C_NETSEC];
        self.cpu_max = self.cpu_max.max(row[C_CPUMAX]);
        self.mem_max = self.mem_max.max(row[C_MEMMAX]);
        self.disk_max = self.disk_max.max(row[C_DISKMAX]);
        self.rx_peak = self.rx_peak.max(row[C_RXPEAK]);
        self.tx_peak = self.tx_peak.max(row[C_TXPEAK]);
    }
}

fn push_point(out: &mut String, b: &Bucket, coverage: f64) {
    use std::fmt::Write;
    if !out.is_empty() {
        out.push(',');
    }
    let known = b.known;
    let seconds = b.net_sec;
    let cpu_avg = if known > 0.0 { Some(b.cpu_sum / known) } else { None };
    let cpu_max = if known > 0.0 { Some(b.cpu_max) } else { None };
    let mem_avg = if known > 0.0 { Some(b.mem_sum / known) } else { None };
    let mem_max = if known > 0.0 { Some(b.mem_max) } else { None };
    let disk_avg = if known > 0.0 { Some(b.disk_sum / known) } else { None };
    let disk_max = if known > 0.0 { Some(b.disk_max) } else { None };
    let rx_rate = if seconds > 0.0 { Some(b.rx_bytes / seconds) } else { None };
    let tx_rate = if seconds > 0.0 { Some(b.tx_bytes / seconds) } else { None };
    let rx_peak = if seconds > 0.0 { Some(b.rx_peak) } else { None };
    let tx_peak = if seconds > 0.0 { Some(b.tx_peak) } else { None };

    let mut s = String::new();
    let _ = write!(
        s,
        "{{\"at\":{},\"samples\":{},\"known\":{},\"coverage\":{},\"online\":{}",
        fmt_num(b.at),
        fmt_num(b.samples),
        fmt_num(known),
        fmt_num(coverage),
        fmt_num(b.online),
    );
    let _ = write!(s, ",\"cpuAvg\":{}", opt(cpu_avg));
    let _ = write!(s, ",\"cpuMax\":{}", opt(cpu_max));
    let _ = write!(s, ",\"memoryAvg\":{}", opt(mem_avg));
    let _ = write!(s, ",\"memoryMax\":{}", opt(mem_max));
    let _ = write!(s, ",\"diskAvg\":{}", opt(disk_avg));
    let _ = write!(s, ",\"diskMax\":{}", opt(disk_max));
    let _ = write!(s, ",\"rxRate\":{}", opt(rx_rate));
    let _ = write!(s, ",\"txRate\":{}", opt(tx_rate));
    let _ = write!(s, ",\"networkSeconds\":{}", fmt_num(seconds));
    let _ = write!(s, ",\"rxBytes\":{}", fmt_num(b.rx_bytes));
    let _ = write!(s, ",\"txBytes\":{}", fmt_num(b.tx_bytes));
    let _ = write!(s, ",\"rxPeak\":{}", opt(rx_peak));
    let _ = write!(s, ",\"txPeak\":{}", opt(tx_peak));
    let _ = write!(s, "}}");

    out.push_str(&s);
}

fn opt(v: Option<f64>) -> String {
    match v {
        Some(x) => fmt_num(x),
        None => "null".to_string(),
    }
}

/// Format a number the way JS `JSON.stringify` would: integers without a
/// trailing `.0`, everything else with full precision.
fn fmt_num(v: f64) -> String {
    if v == v.trunc() && v.is_finite() && v.abs() < 1e15 {
        format!("{}", v as i64)
    } else {
        let s = format!("{}", v);
        s
    }
}

/// `aggregateBuckets(rows, from, to, intervalMs)`.
///
/// # Safety
/// - `data` must point to `rows * 15` valid f64 values.
/// - `out` must be a writable buffer of `out_cap` bytes.
#[no_mangle]
pub unsafe extern "C" fn aggregate_buckets(
    data: *const f64,
    rows: usize,
    from: f64,
    to: f64,
    interval_ms: f64,
    out: *mut u8,
    out_cap: usize,
) -> usize {
    let input = if data.is_null() || rows == 0 {
        &[][..]
    } else {
        slice::from_raw_parts(data, rows * COLS)
    };

    let mut buckets: Vec<(f64, Bucket)> = Vec::new();

    for chunk in input.chunks(COLS) {
        let row = chunk;
        let raw_at = row[C_AT];
        let at = from + ((raw_at - from) / interval_ms).floor() * interval_ms;
        match buckets.iter_mut().find(|(k, _)| (*k - at).abs() < f64::EPSILON) {
            Some((_, b)) => b.merge(row),
            None => buckets.push((at, Bucket::from_row(row))),
        }
    }

    let mut out_text = String::new();
    let mut at = from;
    while at < to {
        let b = buckets.iter().find(|(k, _)| (*k - at).abs() < f64::EPSILON);
        match b {
            Some((_, bucket)) => {
                let known = bucket.known;
                let coverage = {
                    let window = (to - at).min(interval_ms);
                    (known / (window / MINUTE).max(1.0)).min(1.0)
                };
                push_point(&mut out_text, bucket, coverage);
            }
            None => {
                // empty point: all zeros, null averages
                let empty = Bucket {
                    at,
                    samples: 0.0,
                    known: 0.0,
                    online: 0.0,
                    cpu_sum: 0.0,
                    cpu_max: 0.0,
                    mem_sum: 0.0,
                    mem_max: 0.0,
                    disk_sum: 0.0,
                    disk_max: 0.0,
                    rx_bytes: 0.0,
                    tx_bytes: 0.0,
                    net_sec: 0.0,
                    rx_peak: 0.0,
                    tx_peak: 0.0,
                };
                push_point(&mut out_text, &empty, 0.0);
            }
        }
        at += interval_ms;
    }
    let mut wrapped = String::from("[");
    wrapped.push_str(&out_text);
    wrapped.push(']');
    out_text = wrapped;

    let bytes = out_text.as_bytes();
    let n = bytes.len().min(out_cap);
    if !out.is_null() && n > 0 {
        std::ptr::copy_nonoverlapping(bytes.as_ptr(), out, n);
    }
    n
}

/// Keep the symbol alive for older linkers; not strictly required.
#[no_mangle]
pub extern "C" fn altare_analytics_version() -> *const c_void {
    b"0.1.0\0".as_ptr() as *const c_void
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::ptr;

    fn run(from: f64, to: f64, interval_ms: f64, rows: &[[f64; COLS]]) -> String {
        let mut flat = Vec::new();
        for r in rows {
            flat.extend_from_slice(r);
        }
        let mut out = vec![0u8; 8192];
        unsafe {
            let n = aggregate_buckets(
                flat.as_ptr(),
                rows.len(),
                from,
                to,
                interval_ms,
                out.as_mut_ptr(),
                out.len(),
            );
            String::from_utf8(out[..n].to_vec()).unwrap()
        }
    }

    #[test]
    fn aggregates_two_rows_into_one_bucket() {
        let from = 0.0;
        let to = 60_000.0 * 2.0;
        let interval_ms = 60_000.0;
        // two rows in same bucket
        let r1 = [0.0, 1.0, 1.0, 1.0, 10.0, 10.0, 100.0, 100.0, 200.0, 200.0, 5.0, 3.0, 60.0, 0.1, 0.05];
        let r2 = [1.0, 1.0, 1.0, 1.0, 20.0, 20.0, 150.0, 150.0, 250.0, 250.0, 4.0, 2.0, 60.0, 0.2, 0.1];
        let json = run(from, to, interval_ms, &[r1, r2]);
        // bucket at 0 has samples=2, cpuSum=30, cpuMax=20, ...
        assert!(json.contains("\"samples\":2"), "json: {json}");
        assert!(json.contains("\"known\":2"), "json: {json}");
        assert!(json.contains("\"cpuAvg\":15"), "json: {json}");
        assert!(json.contains("\"cpuMax\":20"), "json: {json}");
        // second bucket (at 60000) is empty -> coverage 0, nulls
        assert!(json.contains("\"at\":60000"), "json: {json}");
        assert!(json.contains("\"samples\":0"), "json: {json}");
        assert!(json.contains("\"cpuAvg\":null"), "json: {json}");
    }

    #[test]
    fn empty_input_produces_empty_points() {
        let json = run(0.0, 60_000.0, 60_000.0, &[]);
        assert_eq!(json, "[{\"at\":0,\"samples\":0,\"known\":0,\"coverage\":0,\"online\":0,\"cpuAvg\":null,\"cpuMax\":null,\"memoryAvg\":null,\"memoryMax\":null,\"diskAvg\":null,\"diskMax\":null,\"rxRate\":null,\"txRate\":null,\"networkSeconds\":0,\"rxBytes\":0,\"txBytes\":0,\"rxPeak\":null,\"txPeak\":null}]");
        let _ = ptr::null::<u8>();
    }
}
