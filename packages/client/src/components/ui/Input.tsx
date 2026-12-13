import React, { forwardRef } from 'react';
import { cn } from '@/utils/cn';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  invalid?: boolean;
  variant?: 'default' | 'slim';
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { className, invalid, variant = 'default', ...props },
  ref,
) {
  const base =
    'ui-input w-full rounded-md border bg-transparent text-sm text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-400 dark:placeholder:text-neutral-500 transition ' +
    'outline-none focus-ring ' +
    'disabled:opacity-60 disabled:cursor-not-allowed';

  const variantClasses =
    variant === 'slim'
      ? 'px-3 py-1.25' // match Button size="sm" padding
      : 'px-3 py-1.25'; // match Button size="md" height

  const error = invalid
    ? 'border-red-500 dark:border-red-500 hover:border-red-600 dark:hover:border-red-400 focus-ring-danger focus-visible:border-red-600 dark:focus-visible:border-red-400'
    : 'border-neutral-300 dark:border-neutral-800 hover:border-neutral-400 dark:hover:border-neutral-500 focus-visible:border-neutral-400 dark:focus-visible:border-neutral-500';

  return (
    <input
      ref={ref}
      aria-invalid={invalid || undefined}
      data-invalid={invalid ? 'true' : undefined}
      className={cn(base, variantClasses, error, className)}
      {...props}
    />
  );
});

export default Input;
