/**
 * Request-body schemas for tenant server routes (create, settings, schedules, startup).
 *
 * These schemas intentionally mirror the legacy hand-rolled coercion exactly
 * (String()/Number() coercion, defaults, lax handling of unknown fields) so
 * route behavior and error envelopes stay byte-identical.
 */
import { looseBody } from '../schemas';

const isPosInt = (n: number) => Number.isInteger(n) && n > 0;

/** Body of POST /:tenantId/servers */
export const createServerSchema = looseBody
  .transform((body) => ({
    name: String(body.name || '').trim(),
    eggId: Number(body.eggId),
    memoryMb: Number(body.memoryMb),
    diskMb: Number(body.diskMb),
    cpuPercent: Number(body.cpuPercent),
    location: String(body.location || ''),
  }))
  .superRefine((val, ctx) => {
    if (
      !val.name ||
      !val.location ||
      !isPosInt(val.eggId) ||
      !isPosInt(val.memoryMb) ||
      !isPosInt(val.diskMb) ||
      !isPosInt(val.cpuPercent)
    ) {
      ctx.addIssue({ code: 'custom', message: 'Invalid payload' });
    }
  });

/** Body of PATCH /:tenantId/servers/:id/settings */
export const updateServerSettingsSchema = looseBody
  .transform((body) => ({
    name: typeof body.name === 'string' ? body.name.trim() : undefined,
    description: typeof body.description === 'string' ? body.description.trim() : undefined,
  }))
  .superRefine((val, ctx) => {
    if (val.name === undefined && val.description === undefined) {
      ctx.addIssue({ code: 'custom', message: 'No changes provided' });
    }
  });

// --- Schedules ---

const MISSING_SCHEDULE_FIELDS_MESSAGE = 'Missing required fields: name, minute, hour, day_of_month, month, day_of_week';
const CRON_FIELD_RE = /^(?:\*|\d+(?:-\d+)?)(?:\/[1-9]\d*)?(?:,(?:\*|\d+(?:-\d+)?)(?:\/[1-9]\d*)?)*$/;

interface ScheduleFields {
  name: string;
  minute: string;
  hour: string;
  dayOfMonth: string;
  month: string;
  dayOfWeek: string;
}

function scheduleFields(body: Record<string, unknown>): ScheduleFields {
  return {
    name: String(body.name ?? '').trim(),
    minute: String(body.minute ?? '').trim(),
    hour: String(body.hour ?? '').trim(),
    dayOfMonth: String(body.day_of_month ?? body.dayOfMonth ?? '').trim(),
    month: String(body.month ?? '').trim(),
    dayOfWeek: String(body.day_of_week ?? body.dayOfWeek ?? '').trim(),
  };
}

function hasAllScheduleFields(val: ScheduleFields): boolean {
  return Boolean(val.name && val.minute && val.hour && val.dayOfMonth && val.month && val.dayOfWeek);
}

/** Returns the legacy error message for the first invalid cron field, or null. */
function firstCronError(val: ScheduleFields): string | null {
  const fields: Array<[string, string]> = [
    [val.minute, 'minute'],
    [val.hour, 'hour'],
    [val.dayOfMonth, 'day_of_month'],
    [val.month, 'month'],
    [val.dayOfWeek, 'day_of_week'],
  ];
  for (const [field, fieldName] of fields) {
    if (!CRON_FIELD_RE.test(field)) {
      return `Invalid cron syntax for ${fieldName}: "${field}". Use * for any, numbers, ranges (0-5), or lists (0,2,4)`;
    }
  }
  return null;
}

/** Body of POST /:tenantId/servers/:id/schedules */
export const createScheduleSchema = looseBody
  .transform((body) => ({
    ...scheduleFields(body),
    isActive: body.is_active != null ? Boolean(body.is_active) : body.isActive != null ? Boolean(body.isActive) : true,
  }))
  .superRefine((val, ctx) => {
    if (!hasAllScheduleFields(val)) {
      ctx.addIssue({ code: 'custom', message: MISSING_SCHEDULE_FIELDS_MESSAGE });
      return;
    }
    const cronError = firstCronError(val);
    if (cronError) ctx.addIssue({ code: 'custom', message: cronError });
  });

/** Body of PATCH /:tenantId/servers/:id/schedules/:scheduleId (no cron re-validation, as before) */
export const updateScheduleSchema = looseBody
  .transform((body) => ({
    ...scheduleFields(body),
    isActive:
      body.is_active != null ? Boolean(body.is_active) : body.isActive != null ? Boolean(body.isActive) : undefined,
  }))
  .superRefine((val, ctx) => {
    if (!hasAllScheduleFields(val)) {
      ctx.addIssue({ code: 'custom', message: MISSING_SCHEDULE_FIELDS_MESSAGE });
    }
  });

/** Body of POST .../schedules/:scheduleId/tasks and .../tasks/:taskId */
export const scheduleTaskSchema = looseBody
  .transform((body) => {
    const timeOffsetRaw = body.time_offset ?? body.timeOffset ?? 0;
    return {
      action: String(body.action ?? '').trim(),
      payload: String(body.payload ?? '').trim(),
      timeOffset: typeof timeOffsetRaw === 'string' ? timeOffsetRaw : String(Number(timeOffsetRaw) || 0),
    };
  })
  .superRefine((val, ctx) => {
    if (!val.action) ctx.addIssue({ code: 'custom', message: 'Missing required fields' });
  });

// --- Startup ---

function normalizeEnvironment(input: Record<string, unknown>): Record<string, string> {
  return Object.entries(input).reduce<Record<string, string>>((acc, [key, value]) => {
    if (!key) return acc;
    acc[String(key)] = value == null ? '' : String(value);
    return acc;
  }, {});
}

/** Body of PATCH /:tenantId/servers/:id/startup */
export const updateServerStartupSchema = looseBody
  .transform((body) => {
    const startup = typeof body.startup === 'string' ? body.startup.trim() : undefined;
    const dockerImage = typeof body.dockerImage === 'string' ? body.dockerImage.trim() : undefined;
    let environment: Record<string, string> | null = null;
    if (body.environment && typeof body.environment === 'object' && !Array.isArray(body.environment)) {
      environment = normalizeEnvironment(body.environment as Record<string, unknown>);
    } else if (Array.isArray(body.variables)) {
      const updates: Record<string, string> = {};
      for (const item of body.variables as unknown[]) {
        if (!item || typeof item !== 'object') continue;
        const variable = item as { key?: unknown; name?: unknown; value?: unknown };
        const keyRaw =
          typeof variable.key === 'string' ? variable.key : typeof variable.name === 'string' ? variable.name : null;
        if (!keyRaw) continue;
        const key = keyRaw.trim();
        if (!key) continue;
        updates[key] = variable.value == null ? '' : String(variable.value);
      }
      if (Object.keys(updates).length > 0) {
        environment = updates;
      }
    }
    return { startup, dockerImage, environment };
  })
  .superRefine((val, ctx) => {
    if (val.startup === undefined && val.dockerImage === undefined && !val.environment) {
      ctx.addIssue({ code: 'custom', message: 'No changes provided' });
    }
  });
