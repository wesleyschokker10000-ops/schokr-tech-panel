import { getLanguage } from '@/i18n';
import type { AnalyticsPoint, AnalyticsState } from '@/api/types';
export const DAY = 86_400_000;
export const RANGE_OPTIONS = [
  { value: '1', label: '1 hour' },
  { value: '6', label: '6 hours' },
  { value: '24', label: '24 hours' },
  { value: '168', label: '7 days' },
  { value: '720', label: '30 days' },
  { value: '2160', label: '90 days' },
  { value: '4320', label: '180 days' },
  { value: 'custom', label: 'Custom range' },
];
export const stateLabel = (state: AnalyticsState) =>
  ({
    running: 'Running',
    offline: 'Offline',
    unknown: 'No data',
    starting: 'Starting',
    stopping: 'Stopping',
    installing: 'Installing',
    suspended: 'Suspended',
  })[state];
export function duration(ms: number) {
  if (ms <= 0) return '0 min';
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return '<1 min';
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ${minutes % 60}m`;
  return `${Math.floor(hours / 24)}d ${hours % 24}h`;
}
export function formatBytes(bytes: number | null) {
  if (bytes == null || !Number.isFinite(bytes)) return '—';
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
  const i = Math.min(4, Math.max(0, Math.floor(Math.log(Math.max(1, bytes)) / Math.log(1024))));
  return `${(bytes / 1024 ** i).toLocaleString(getLanguage(), { maximumFractionDigits: i > 1 ? 2 : 0 })} ${units[i]}`;
}
export function csvForPoints(points: AnalyticsPoint[]) {
  const rows = points.map((point) =>
    [
      new Date(point.at).toISOString(),
      point.samples,
      point.known,
      point.cpuAvg,
      point.cpuMax,
      point.memoryAvg,
      point.memoryMax,
      point.diskAvg,
      point.diskMax,
      point.rxRate,
      point.txRate,
      point.rxBytes,
      point.txBytes,
      point.rxPeak,
      point.txPeak,
    ]
      .map((value) => value ?? '')
      .join(','),
  );
  return [
    'time_utc,samples,known_samples,cpu_average_percent,cpu_peak_percent,memory_average_bytes,memory_peak_bytes,disk_average_bytes,disk_peak_bytes,receive_bytes_per_second,send_bytes_per_second,received_bytes,sent_bytes,receive_peak_bytes_per_second,send_peak_bytes_per_second',
    ...rows,
  ].join('\r\n');
}
export const localInputDate = (at: number) =>
  new Date(at - new Date(at).getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
