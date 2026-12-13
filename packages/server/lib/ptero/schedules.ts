import { mapSchedule, mapTask } from './mappers';
import type { PteroHttp } from './http';
import type {
  PteroClient,
  PteroItemResponse,
  PteroListResponse,
  PteroMaybeWrapped,
  PteroScheduleAttributes,
  PteroScheduleTaskAttributes,
} from './types';

export function createScheduleOps(
  http: PteroHttp,
): Pick<
  PteroClient,
  | 'listServerSchedules'
  | 'createServerSchedule'
  | 'getServerSchedule'
  | 'updateServerSchedule'
  | 'deleteServerSchedule'
  | 'createServerScheduleTask'
  | 'updateServerScheduleTask'
  | 'deleteServerScheduleTask'
> {
  const { clientGet, clientPost, clientDelete } = http;

  return {
    async listServerSchedules(serverIdentifier: string) {
      const json = await clientGet<PteroListResponse<PteroScheduleAttributes>>(
        `/servers/${serverIdentifier}/schedules`,
      );
      const data = Array.isArray(json?.data) ? json.data : [];
      return data.map((entry) => mapSchedule(entry?.attributes ?? {}));
    },
    async createServerSchedule(serverIdentifier: string, payload) {
      // Validate cron fields - must be valid cron syntax or wildcards
      const validateCronField = (field: string, fieldName: string) => {
        if (!field || typeof field !== 'string') {
          throw new Error(`${fieldName} is required and must be a string`);
        }
        const trimmed = field.trim();
        // Allow wildcards, numbers, ranges, and lists
        if (!/^(\*|(\d+(-\d+)?)(,(\d+(-\d+)?))*|(\d+\/\d+))$/.test(trimmed)) {
          throw new Error(`${fieldName} has invalid cron syntax: "${trimmed}"`);
        }
        return trimmed;
      };

      const minute = validateCronField(payload.minute, 'minute');
      const hour = validateCronField(payload.hour, 'hour');
      const dayOfMonth = validateCronField(payload.dayOfMonth, 'day_of_month');
      const month = validateCronField(payload.month, 'month');
      const dayOfWeek = validateCronField(payload.dayOfWeek, 'day_of_week');

      const body = {
        name: payload.name,
        minute,
        hour,
        day_of_month: dayOfMonth,
        month,
        day_of_week: dayOfWeek,
        is_active: payload.isActive ?? true,
      };
      const json = await clientPost<PteroItemResponse<PteroScheduleAttributes>>(
        `/servers/${serverIdentifier}/schedules`,
        body,
      );
      const a: PteroMaybeWrapped<PteroScheduleAttributes> = json?.attributes ?? json ?? {};
      return {
        id: Number(a.id ?? 0),
        name: String(a.name ?? payload.name),
        cron: {
          minute: String(a.cron?.minute ?? payload.minute),
          hour: String(a.cron?.hour ?? payload.hour),
          dayOfMonth: String(a.cron?.day_of_month ?? payload.dayOfMonth),
          month: String(a.cron?.month ?? payload.month),
          dayOfWeek: String(a.cron?.day_of_week ?? payload.dayOfWeek),
        },
        isActive: Boolean(a.is_active ?? payload.isActive ?? true),
        isProcessing: Boolean(a.is_processing ?? false),
        lastRunAt: a.last_run_at != null ? String(a.last_run_at) : null,
        nextRunAt: a.next_run_at != null ? String(a.next_run_at) : null,
        createdAt: String(a.created_at ?? new Date().toISOString()),
        updatedAt: String(a.updated_at ?? new Date().toISOString()),
        tasks: [],
      };
    },
    async getServerSchedule(serverIdentifier: string, scheduleId: number) {
      const json = await clientGet<PteroItemResponse<PteroScheduleAttributes>>(
        `/servers/${serverIdentifier}/schedules/${scheduleId}`,
      );
      return mapSchedule(json?.attributes ?? json ?? {}, { id: scheduleId });
    },
    async updateServerSchedule(serverIdentifier: string, scheduleId: number, payload) {
      const body = {
        name: payload.name,
        minute: payload.minute,
        hour: payload.hour,
        day_of_month: payload.dayOfMonth,
        month: payload.month,
        day_of_week: payload.dayOfWeek,
        is_active: payload.isActive ?? true,
      };
      const json = await clientPost<PteroItemResponse<PteroScheduleAttributes>>(
        `/servers/${serverIdentifier}/schedules/${scheduleId}`,
        body,
      );
      return mapSchedule(json?.attributes ?? json ?? {}, {
        id: scheduleId,
        name: payload.name,
        cron: payload,
        isActive: payload.isActive,
      });
    },
    async deleteServerSchedule(serverIdentifier: string, scheduleId: number) {
      await clientDelete(`/servers/${serverIdentifier}/schedules/${scheduleId}`);
    },
    async createServerScheduleTask(serverIdentifier: string, scheduleId: number, payload) {
      const body = {
        action: payload.action,
        payload: payload.payload,
        time_offset: typeof payload.timeOffset === 'string' ? payload.timeOffset : String(payload.timeOffset ?? 0),
      };
      const json = await clientPost<PteroItemResponse<PteroScheduleTaskAttributes>>(
        `/servers/${serverIdentifier}/schedules/${scheduleId}/tasks`,
        body,
      );
      return mapTask(json);
    },
    async updateServerScheduleTask(serverIdentifier: string, scheduleId: number, taskId: number, payload) {
      const body = {
        action: payload.action,
        payload: payload.payload,
        time_offset: typeof payload.timeOffset === 'string' ? payload.timeOffset : String(payload.timeOffset ?? 0),
      };
      const json = await clientPost<PteroItemResponse<PteroScheduleTaskAttributes>>(
        `/servers/${serverIdentifier}/schedules/${scheduleId}/tasks/${taskId}`,
        body,
      );
      return mapTask(json, taskId);
    },
    async deleteServerScheduleTask(serverIdentifier: string, scheduleId: number, taskId: number) {
      await clientDelete(`/servers/${serverIdentifier}/schedules/${scheduleId}/tasks/${taskId}`);
    },
  };
}
