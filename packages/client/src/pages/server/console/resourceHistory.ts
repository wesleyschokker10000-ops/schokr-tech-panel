import type { ServerStats } from './types';
export interface ResourceSample {
  time: number;
  memory: number;
  cpu: number;
  disk: number;
  rx: number | null;
  tx: number | null;
  rxTotal: number;
  txTotal: number;
}
export function addResourceSample(history: ResourceSample[], stats: ServerStats, time: number): ResourceSample[] {
  const last = history.at(-1);
  const seconds = last ? (time - last.time) / 1000 : 0;
  if (last && seconds <= 0) return history;
  const finite = (value: number) => (Number.isFinite(value) ? Math.max(0, value) : 0);
  const rate = (total: number, prior: number | undefined) =>
    prior != null && seconds > 0 && total >= prior ? finite((total - prior) / seconds) : null;
  return [
    ...history,
    {
      time,
      memory: finite(stats.memory_bytes),
      cpu: finite(stats.cpu_absolute),
      disk: finite(stats.disk_bytes),
      rx: rate(stats.network.rx_bytes, last?.rxTotal),
      tx: rate(stats.network.tx_bytes, last?.txTotal),
      rxTotal: stats.network.rx_bytes,
      txTotal: stats.network.tx_bytes,
    },
  ].slice(-60);
}
