/**
 * Authentication validation schemas
 */
import { z } from 'zod';

export const registerSchema = z.object({
  email: z.string().trim().max(254).toLowerCase().email({ message: 'Enter a valid email address' }),
  username: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_.-]+$/, { message: 'Use letters, numbers, dots, underscores, or hyphens for your username' })
    .min(3, { message: 'Username must be at least 3 characters' })
    .max(32, { message: 'Username must be at most 32 characters' }),
  password: z
    .string()
    .min(8, { message: 'Password must be at least 8 characters' })
    .max(128, { message: 'Password must be at most 128 characters' }),
  referralCode: z.string().trim().max(64).optional(),
  capToken: z.string().max(8192).optional(),
});

export const loginSchema = z.object({
  identifier: z.string().trim().max(254).min(3, { message: 'Enter a valid email or username' }), // email or username
  password: z.string().min(8, { message: 'Password must be at least 8 characters' }).max(128),
  capToken: z.string().max(8192).optional(),
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
