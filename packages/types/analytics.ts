export type AnalyticsState = 'running' | 'offline' | 'starting' | 'stopping' | 'installing' | 'suspended' | 'unknown';
export interface StatePeriod {
  id: string;
  serverId: string;
  fromAt: number;
  toAt: number | null;
  state: AnalyticsState;
}
export interface AnalyticsPoint {
  at: number;
  samples: number;
  known: number;
  coverage: number;
  online: number;
  cpuAvg: number | null;
  cpuMax: number | null;
  memoryAvg: number | null;
  memoryMax: number | null;
  diskAvg: number | null;
  diskMax: number | null;
  rxRate: number | null;
  txRate: number | null;
  networkSeconds: number;
  rxBytes: number;
  txBytes: number;
  rxPeak: number | null;
  txPeak: number | null;
}
export interface AnalyticsResponse {
  from: number;
  to: number;
  resolutionMinutes: number;
  intervalMs: number;
  firstCollectedAt: number | null;
  lastCollectedAt: number | null;
  points: AnalyticsPoint[];
  periods: StatePeriod[];
  summary: {
    onlineMs: number;
    offlineMs: number;
    unknownMs: number;
    otherMs: number;
    uptimePercent: number | null;
    coveragePercent: number;
  };
  limits: { memoryMb: number; diskMb: number; cpuPercent: number };
}
