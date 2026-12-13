import { z } from 'zod';
import { MAX_BALANCE_CENTS } from '@heliactyl/economy';
const adjustment = z.object({
  identifier: z.string().trim().min(1).max(254),
  creditsCents: z.number().int().min(0).max(MAX_BALANCE_CENTS),
  reason: z.string().trim().max(512).optional(),
});
export const setCreditsSchema = adjustment;
export const addOrRemoveCreditsSchema = adjustment.extend({
  creditsCents: z.number().int().min(1).max(MAX_BALANCE_CENTS),
});
