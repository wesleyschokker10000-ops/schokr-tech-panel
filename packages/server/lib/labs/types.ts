export interface LabTemplateRow {
  id: string;
  tenantId: string | null;
  name: string;
  descriptionMd: string | null;
  eggId: number;
  startupVariables: Record<string, string> | string | null;
  memoryMb: number;
  diskMb: number;
  cpuPercent: number;
  locationId: number | null;
  initialSnapshotId: string | null;
  initialFiles: Array<{ path: string; content: string }> | string | null;
  expiryDays: number;
  isStarter: number | boolean;
  isActive: number | boolean;
  createdByUserId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CohortRow {
  id: string;
  tenantId: string;
  name: string;
  labTemplateId: string;
  budgetPocketId: string | null;
  joinCode: string;
  startsAt: string | null;
  endsAt: string | null;
  sessionWindows: Array<{ days: number[]; start: string; end: string }> | string | null;
  autoResetEnabled: number | boolean;
  autoResetHourUtc: number;
  autoDeleteExpired: number | boolean;
  maxConcurrentLabs: number;
  status: string;
  createdByUserId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CohortLabRow {
  id: string;
  cohortId: string;
  memberUserId: string;
  serverId: string | null;
  status: string;
  requestKey: string;
  lastError: string | null;
  baselineSnapshotId: string | null;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export function parseJsonArray<T>(value: unknown): T[] {
  if (Array.isArray(value)) return value as T[];
  if (typeof value !== 'string' || !value.trim()) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

export function parseJsonObject(value: unknown): Record<string, string> {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, string>;
  if (typeof value !== 'string' || !value.trim()) return {};
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}
