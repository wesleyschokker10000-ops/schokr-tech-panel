import React, { forwardRef } from 'react';
import { cn } from '@/utils/cn';

export interface TextAreaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  invalid?: boolean;
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextAreaProps>(function TextArea(
  { className, invalid, style, ...props },
  ref,
) {
  const base =
    'ui-input w-full rounded-md border border-neutral-300 dark:border-neutral-800 bg-transparent px-3 py-1.25 text-sm text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-400 dark:placeholder:text-neutral-500 transition ' +
    'hover:border-neutral-400 dark:hover:border-neutral-500 outline-none focus-ring ' +
    'focus-visible:border-neutral-400 dark:focus-visible:border-neutral-500 disabled:opacity-60 disabled:cursor-not-allowed';
  const error = invalid ? 'border-red-500 focus-ring-danger focus-visible:border-red-600' : '';

  return (
    <textarea
      ref={ref}
      aria-invalid={invalid || undefined}
      data-invalid={invalid ? 'true' : undefined}
      className={cn(base, error, className)}
      style={style}
      {...props}
    />
  );
});

export const TextArea = Textarea;

export default Textarea;
