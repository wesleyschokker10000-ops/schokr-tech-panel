import { z } from 'zod';
const quantity = z.number().int().min(0).max(10_000_000).default(0);
/** Quantities are exact positive units; numeric strings and fractional units are rejected. */
export const storePurchaseSchema = z
  .object({
    expectedCostCents: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER).optional(),
    memoryMb: quantity,
    diskMb: quantity,
    cpuPercent: quantity,
    serverSlots: z.number().int().min(0).max(1000).default(0),
  })
  .refine((value) => [value.memoryMb, value.diskMb, value.cpuPercent, value.serverSlots].some((amount) => amount > 0), {
    message: 'No resources specified',
  });
