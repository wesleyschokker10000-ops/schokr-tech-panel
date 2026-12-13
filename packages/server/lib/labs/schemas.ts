import { z } from 'zod';

const initialFile = z.object({ path: z.string().trim().min(1).max(300), content: z.string().max(200_000) }).strict();

const check = z
  .object({
    label: z.string().trim().min(1).max(160),
    description: z.string().trim().max(1000).optional(),
    sortOrder: z.number().int().min(0).max(10_000).optional(),
  })
  .strict();

const sessionWindow = z
  .object({
    days: z.array(z.number().int().min(0).max(6)).max(7),
    start: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    end: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  })
  .strict();

export const createLabTemplateSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    descriptionMd: z.string().max(20_000).optional(),
    eggId: z.number().int().positive(),
    startupVariables: z.record(z.string(), z.string().max(1000)).optional(),
    memoryMb: z.number().int().min(128).max(65_536),
    diskMb: z.number().int().min(256).max(204_800),
    cpuPercent: z.number().int().min(10).max(1600),
    locationId: z.number().int().positive().nullable().optional(),
    initialSnapshotId: z.string().uuid().nullable().optional(),
    initialFiles: z.array(initialFile).max(50).optional(),
    expiryDays: z.number().int().min(1).max(365).optional(),
    checks: z.array(check).max(50).optional(),
  })
  .strict();

export const updateLabTemplateSchema = createLabTemplateSchema.partial().strict();

export const createCohortSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    labTemplateId: z.string().uuid(),
    budgetPocketId: z.string().uuid().nullable().optional(),
    startsAt: z.string().datetime({ offset: true }).nullable().optional(),
    endsAt: z.string().datetime({ offset: true }).nullable().optional(),
    sessionWindows: z.array(sessionWindow).max(14).optional(),
    autoResetEnabled: z.boolean().optional(),
    autoResetHourUtc: z.number().int().min(0).max(23).optional(),
    autoDeleteExpired: z.boolean().optional(),
    maxConcurrentLabs: z.number().int().min(1).max(500).optional(),
  })
  .strict();

export const updateCohortSchema = createCohortSchema.partial().strict();

export const resetCohortSchema = z
  .object({
    memberUserId: z.string().uuid().optional(),
  })
  .strict();
