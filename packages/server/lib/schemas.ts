/**
 * Shared zod helpers for request-body schemas.
 */
import { z, type ZodError } from 'zod';

/**
 * Base schema for JSON request bodies that mirrors the legacy
 * `(await c.req.json().catch(() => ({})))` + optional-chained field access
 * pattern: any non-record JSON body (null, arrays, primitives) behaves
 * exactly like an empty object, and unknown fields are tolerated.
 */
export const looseBody = z.preprocess(
  (value) => (typeof value === 'object' && value !== null && !Array.isArray(value) ? value : {}),
  z.record(z.string(), z.unknown()),
);

/** Shape validation failures consistently for forms and API consumers. */
export function zodErrorResponse(error: ZodError) {
  const details = error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message }));
  return { error: details[0]?.message || 'Invalid payload', details };
}
