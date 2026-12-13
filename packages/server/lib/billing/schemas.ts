import { z } from 'zod';

export const checkoutSchema = z.object({
  amountUsdCents: z.number().int().positive().max(10_000_000),
});

export const confirmCheckoutSchema = z.object({
  sessionId: z.string().trim().min(1).max(255),
});

export const confirmIntentSchema = z
  .object({
    purchaseId: z.string().trim().min(1).max(128).optional(),
    paymentIntentId: z.string().trim().min(1).max(255).optional(),
  })
  .refine((value) => value.purchaseId || value.paymentIntentId, { message: 'Missing identifiers' });
