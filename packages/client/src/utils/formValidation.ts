import { z } from 'zod';
import { parseCreditAmount } from './credits';

export type Validator = (value: string) => string | undefined;
export type FieldRules = {
  required?: boolean;
  minLength?: number;
  maxLength?: number;
  type?: string;
  validate?: Validator;
};

export function fieldError(value: string, rules: FieldRules): string | undefined {
  const text = rules.type === 'password' ? value : value.trim();
  if (!text) return rules.required ? 'This field is required.' : undefined;
  if (rules.minLength !== undefined && text.length < rules.minLength)
    return `Use at least ${rules.minLength} characters.`;
  if (rules.maxLength !== undefined && text.length > rules.maxLength)
    return `Use no more than ${rules.maxLength} characters.`;
  if (rules.type === 'email' && !z.email().safeParse(text).success) return 'Enter a valid email address.';
  return rules.validate?.(value);
}

export const usernameError: Validator = (value) =>
  /^[A-Za-z0-9_.-]+$/.test(value.trim())
    ? undefined
    : 'Use letters, numbers, dots, underscores, or hyphens for your username.';

export const handleError: Validator = (value) =>
  /^[a-z0-9._]{3,20}$/.test(value.trim().replace(/^@/, ''))
    ? undefined
    : 'Handle must be 3–20 characters: lowercase letters, numbers, dots or underscores.';

export function creditAmountError(value: string, availableCents: number): string | undefined {
  const cents = parseCreditAmount(value);
  if (cents === null || cents <= 0) return 'Enter a positive amount with up to 2 decimal places.';
  if (cents > availableCents) return 'This amount exceeds your available balance.';
}

export function fileNameError(value: string, fullPath = false): string | undefined {
  const name = value.trim();
  const segments = fullPath ? name.replace(/^\//, '').split('/') : [name];
  if (
    segments.some(
      (part) =>
        !part ||
        part === '.' ||
        part === '..' ||
        part.includes('/') ||
        part.includes('\\') ||
        Array.from(part).some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127),
    )
  )
    return fullPath
      ? 'Enter a valid destination path without . or .. segments.'
      : 'Enter a name without slashes, . or .. segments.';
  if (segments.some((part) => new TextEncoder().encode(part).length > 255))
    return 'Each file or folder name must be 255 bytes or fewer.';
}

export const taskOffsetError: Validator = (value) =>
  /^\d+$/.test(value.trim()) && Number.isSafeInteger(Number(value)) && Number(value) <= 900
    ? undefined
    : 'Enter a whole number from 0 to 900 seconds.';

// Numeric cron syntax supported by the panel: wildcards, lists, ranges and steps.
export function cronFieldError(value: string, key: string): string | undefined {
  const bounds: Record<string, [number, number]> = {
    minute: [0, 59],
    hour: [0, 23],
    dayOfMonth: [1, 31],
    month: [1, 12],
    dayOfWeek: [0, 6],
  };
  const [min, max] = bounds[key] ?? [0, 59];
  const valid = value
    .trim()
    .split(',')
    .every((part) => {
      const match = /^(\*|\d+(?:-\d+)?)(?:\/(\d+))?$/.exec(part);
      if (!match) return false;
      if (match[2] && (Number(match[2]) < 1 || Number(match[2]) > max - min + 1)) return false;
      if (match[1] === '*') return true;
      const range = match[1].split('-').map(Number);
      return range.every((n) => n >= min && n <= max) && (range.length === 1 || range[0] <= range[1]);
    });
  return valid ? undefined : `Use cron values from ${min} to ${max}, with *, ranges, lists or steps.`;
}

export function nonNegativeIntegerError(value: string, max = 10_000_000): string | undefined {
  if (!/^\d+$/.test(value.trim()) || !Number.isSafeInteger(Number(value))) return 'Enter a whole number of 0 or more.';
  if (Number(value) > max) return `Enter ${max} or less.`;
}

export const purchaseAmountError: Validator = (value) => {
  const cents = parseCreditAmount(value);
  return cents !== null && cents >= 500 && cents <= 200000
    ? undefined
    : 'Enter an amount from $5.00 to $2,000.00 with up to 2 decimal places.';
};
