import type {
  PteroBackup,
  PteroBackupAttributes,
  PteroMaybeWrapped,
  PteroSchedule,
  PteroScheduleAttributes,
  PteroScheduleTask,
  PteroScheduleTaskAttributes,
  PteroSignedUrlResponse,
} from './types';

export function extractAttributeUrl(json: PteroSignedUrlResponse | null | undefined, what: string): string {
  const url = json?.data?.attributes?.url ?? json?.attributes?.url ?? json?.url ?? json?.data?.url;
  if (!url || typeof url !== 'string') {
    throw new Error(`Failed to resolve ${what} URL`);
  }
  return url;
}

export function mapBackup(
  a: PteroMaybeWrapped<PteroBackupAttributes>,
  fallback: { uuid?: string; name?: string } = {},
): PteroBackup {
  return {
    successful: a.is_successful,
    uuid: String(a.uuid ?? fallback.uuid ?? a.id ?? crypto.randomUUID()),
    name: String(a.name ?? fallback.name ?? ''),
    sha256Hash: a.sha256_hash != null ? String(a.sha256_hash) : null,
    bytes: Number(a.bytes ?? 0),
    createdAt: String(a.created_at ?? a.createdAt ?? new Date().toISOString()),
    completedAt: a.completed_at != null ? String(a.completed_at) : null,
  };
}

export function mapTask(
  t: PteroMaybeWrapped<PteroScheduleTaskAttributes> | null | undefined,
  fallbackId?: number,
): PteroScheduleTask {
  const a: PteroMaybeWrapped<PteroScheduleTaskAttributes> = t?.attributes ?? t ?? {};
  return {
    id: Number(a.id ?? fallbackId ?? 0),
    sequenceId: Number(a.sequence_id ?? a.sequenceId ?? 0),
    action: String(a.action ?? ''),
    payload: String(a.payload ?? ''),
    timeOffset: Number(a.time_offset ?? a.offset ?? 0),
    isQueued: Boolean(a.is_queued ?? false),
    createdAt: String(a.created_at ?? new Date().toISOString()),
    updatedAt: String(a.updated_at ?? new Date().toISOString()),
  };
}

export function mapSchedule(
  a: PteroMaybeWrapped<PteroScheduleAttributes>,
  fallback: {
    id?: number;
    name?: string;
    cron?: { minute?: string; hour?: string; dayOfMonth?: string; month?: string; dayOfWeek?: string };
    isActive?: boolean;
  } = {},
): PteroSchedule {
  const relTasks = a?.relationships?.tasks?.data ?? a?.relationships?.tasks ?? [];
  const tasks = Array.isArray(relTasks) ? relTasks.map((t) => mapTask(t)) : [];
  return {
    id: Number(a.id ?? fallback.id ?? 0),
    name: String(a.name ?? fallback.name ?? ''),
    cron: {
      minute: String(a.cron?.minute ?? fallback.cron?.minute ?? '*'),
      hour: String(a.cron?.hour ?? fallback.cron?.hour ?? '*'),
      dayOfMonth: String(a.cron?.day_of_month ?? fallback.cron?.dayOfMonth ?? '*'),
      month: String(a.cron?.month ?? fallback.cron?.month ?? '*'),
      dayOfWeek: String(a.cron?.day_of_week ?? fallback.cron?.dayOfWeek ?? '*'),
    },
    isActive: Boolean(a.is_active ?? fallback.isActive ?? true),
    isProcessing: Boolean(a.is_processing ?? false),
    lastRunAt: a.last_run_at != null ? String(a.last_run_at) : null,
    nextRunAt: a.next_run_at != null ? String(a.next_run_at) : null,
    createdAt: String(a.created_at ?? new Date().toISOString()),
    updatedAt: String(a.updated_at ?? new Date().toISOString()),
    tasks,
  };
}
