export const MINUTE = 60_000;
export const DAY = 86_400_000;
export const RETENTION = [
  { resolution: 1, days: 2 },
  { resolution: 15, days: 30 },
  { resolution: 60, days: 180 },
] as const;
import type { AnalyticsState } from '@heliactyl/types/analytics';
export type { AnalyticsState, StatePeriod, AnalyticsPoint, AnalyticsResponse } from '@heliactyl/types/analytics';
export interface Observation {
  serverId: string;
  at: number;
  nodeId: number | null;
  state: AnalyticsState;
  cpu: number | null;
  memory: number | null;
  disk: number | null;
  rxTotal: number | null;
  txTotal: number | null;
  uptime: number | null;
}
export interface Cursor extends Observation {
  periodId: string;
}
export interface MetricBucket {
  id: string;
  serverId: string;
  resolution: number;
  at: number;
  samples: number;
  known: number;
  online: number;
  cpuSum: number;
  cpuMax: number;
  memorySum: number;
  memoryMax: number;
  diskSum: number;
  diskMax: number;
  rxBytes: number;
  txBytes: number;
  networkSeconds: number;
  rxPeak: number;
  txPeak: number;
}
