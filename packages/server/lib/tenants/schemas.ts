/**
 * Request-body schemas for tenant routes (wallet, pockets, members, roles, password).
 *
 * Financial values require exact integers; presentation fields have bounded defaults.
 */
import { z } from 'zod';
import { MAX_BALANCE_CENTS } from '@heliactyl/economy';
import { looseBody } from '../schemas';
import { ALL_PERMISSIONS } from './rbac';
import { validatePassword } from './validation';

// --- Wallet ---

/** Body of POST /:tenantId/wallet/transfer */
export const walletTransferSchema = z.object({
  to: z.string().trim().min(1).max(254),
  amountCents: z.number().int().min(1).max(MAX_BALANCE_CENTS),
});

// --- Pockets ---

const pocketPresentation = z.object({
  name: z.string().trim().min(1).max(32),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  icon: z.string().regex(/^[a-zA-Z0-9_-]{1,40}$/),
});

/** Body of POST /:tenantId/wallet/pockets */
export const createPocketSchema = pocketPresentation
  .extend({
    name: pocketPresentation.shape.name.default('New Pocket'),
    color: pocketPresentation.shape.color.default('#3b82f6'),
    icon: pocketPresentation.shape.icon.default('wallet'),
    type: z.enum(['regular', 'savings', 'staking']).default('regular'),
    stakingDurationDays: z
      .union([z.literal(7), z.literal(30), z.literal(90)])
      .nullable()
      .default(null),
  })
  .superRefine((val, ctx) => {
    if (val.type === 'staking' && !val.stakingDurationDays) {
      ctx.addIssue({ code: 'custom', message: 'Staking duration must be 7, 30, or 90 days' });
    }
    if (val.type !== 'staking' && val.stakingDurationDays !== null)
      ctx.addIssue({ code: 'custom', message: 'Only staking pockets have a duration' });
  });

/** Body of PATCH /:tenantId/wallet/pockets/:pocketId */
export const updatePocketSchema = pocketPresentation
  .partial()
  .refine((value) => Object.keys(value).length > 0, { message: 'No updates supplied' });

/** Body of POST /:tenantId/wallet/pockets/:pocketId/transfer */
export const pocketTransferSchema = z
  .object({
    amountCents: z.number().int().min(1).max(MAX_BALANCE_CENTS),
    direction: z.enum(['to_pocket', 'from_pocket', 'to_pocket_id']).default('to_pocket'),
    toPocketId: z.string().min(1).max(128).nullable().default(null),
  })
  .refine((value) => value.direction !== 'to_pocket_id' || value.toPocketId !== null, {
    message: 'Destination pocket required',
  });

// --- Members ---

/** Body of POST /:tenantId/members */
export const addMemberSchema = looseBody
  .transform((body) => ({
    userId: String(body.userId || ''),
    role: body.role,
  }))
  .superRefine((val, ctx) => {
    if (!val.userId) ctx.addIssue({ code: 'custom', message: 'userId is required' });
  });

/** Body of POST /:tenantId/members/by-email */
export const addMemberByEmailSchema = looseBody.transform((body) => ({
  email: String(body.email || '').toLowerCase(),
  role: body.role,
}));

/** Body of PATCH /:tenantId/members/:userId/role */
export const setMemberRoleSchema = looseBody
  .transform((body) => ({ role: String(body.role || '').trim() }))
  .superRefine((val, ctx) => {
    if (!val.role) ctx.addIssue({ code: 'custom', message: 'Role is required' });
  });

// --- Password ---

/** Body of POST /:tenantId/password */
export const setTenantPasswordSchema = looseBody
  .transform((body) => ({ password: String(body.password || '').trim() }))
  .superRefine((val, ctx) => {
    const validation = validatePassword(val.password);
    if (!validation.valid) {
      ctx.addIssue({ code: 'custom', message: validation.error ?? 'Invalid password' });
    }
  });

// --- Roles ---

function cleanPermissionList(input: unknown): string[] {
  const list = Array.isArray(input) ? input.map((v) => String(v)) : [];
  const set = new Set(list.filter((p) => (ALL_PERMISSIONS as string[]).includes(p)));
  return Array.from(set);
}

/** Shared by serverIds and dashboardSections: trims entries, '*' wins, dedupes. */
function cleanStarList(input: unknown): string[] {
  const list = Array.isArray(input) ? input.map((v) => String(v).trim()).filter(Boolean) : [];
  if (list.includes('*')) return ['*'];
  return Array.from(new Set(list));
}

/** Body of POST /:tenantId/roles */
export const createRoleSchema = looseBody
  .transform((body) => ({
    name: String(body.name || '')
      .trim()
      .slice(0, 64),
    description: String(body.description || '')
      .trim()
      .slice(0, 200),
    permissions: cleanPermissionList(body.permissions),
    serverIds: cleanStarList(body.serverIds),
    dashboardSections: cleanStarList(body.dashboardSections),
  }))
  .superRefine((val, ctx) => {
    if (!val.name) ctx.addIssue({ code: 'custom', message: 'Role name is required' });
  });

/** Body of PATCH /:tenantId/roles/:roleId; absent fields stay undefined. */
export const updateRoleSchema = looseBody
  .transform((body) => ({
    name:
      body.name !== undefined
        ? String(body.name || '')
            .trim()
            .slice(0, 64)
        : undefined,
    description:
      body.description !== undefined
        ? String(body.description || '')
            .trim()
            .slice(0, 200) || null
        : undefined,
    permissions: body.permissions !== undefined ? JSON.stringify(cleanPermissionList(body.permissions)) : undefined,
    serverIds: body.serverIds !== undefined ? JSON.stringify(cleanStarList(body.serverIds)) : undefined,
    dashboardSections:
      body.dashboardSections !== undefined ? JSON.stringify(cleanStarList(body.dashboardSections)) : undefined,
  }))
  .superRefine((val, ctx) => {
    if (Object.values(val).every((field) => field === undefined)) {
      ctx.addIssue({ code: 'custom', message: 'No updates supplied' });
    }
  });
