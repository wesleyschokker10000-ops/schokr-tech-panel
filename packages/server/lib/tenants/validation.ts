/**
 * Validation utilities for tenant operations
 */

/**
 * Validate password length
 */
export function validatePassword(password: string): { valid: boolean; error?: string } {
  if (password.length < 8 || password.length > 128) {
    return { valid: false, error: 'Password must be 8-128 characters' };
  }
  return { valid: true };
}

/**
 * Validate wallet handle
 */
export function validateHandle(handle: string): { valid: boolean; error?: string } {
  const normalized = handle.trim().replace(/^@/, '').toLowerCase();
  if (normalized.length === 0) {
    return { valid: true }; // Allow empty handle (will be set to null)
  }
  const valid = /^[a-z0-9._]{3,20}$/.test(normalized);
  if (!valid) {
    return {
      valid: false,
      error: 'Handle must be 3-20 chars: lowercase letters, numbers, dot or underscore',
    };
  }
  return { valid: true, error: undefined };
}

/**
 * Normalize handle by removing @ prefix and converting to lowercase
 */
export function normalizeHandle(handle: string): string {
  return handle.trim().replace(/^@/, '').toLowerCase();
}
