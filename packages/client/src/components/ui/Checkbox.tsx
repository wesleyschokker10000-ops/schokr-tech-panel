import React from 'react';
import { cn } from '@/utils/cn';

export interface CheckboxProps {
  checked?: boolean;
  defaultChecked?: boolean;
  indeterminate?: boolean;
  className?: string;
  onChange?: (checked: boolean) => void;
  ariaLabel?: string;
}

export function Checkbox({ checked, defaultChecked, indeterminate, className, onChange, ariaLabel }: CheckboxProps) {
  const [internalChecked, setInternalChecked] = React.useState<boolean>(!!defaultChecked);
  const isControlled = typeof checked === 'boolean';
  const current = isControlled ? !!checked : internalChecked;

  const handleToggle = () => {
    const next = !current;
    if (!isControlled) setInternalChecked(next);
    onChange?.(next);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      handleToggle();
    }
  };

  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={current}
      aria-label={ariaLabel}
      onClick={handleToggle}
      onKeyDown={handleKeyDown}
      className={cn(
        // Size and shape
        'h-4 w-4 rounded-[3px]',
        // Base border/shadow
        'border shadow-xs',
        // Visuals: choose ONE set to avoid conflicting utilities
        current && !indeterminate
          ? 'bg-black text-white border-black dark:bg-white dark:text-black dark:border-white'
          : 'bg-white hover:bg-neutral-100 dark:hover:bg-neutral-700 border-neutral-200 text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100 dark:border-neutral-600',
        'opacity-80 hover:opacity-100',
        // Animation
        'transition-all duration-150 ease-out',
        // Remove border look
        'outline-none ring-0',
        // Center content
        'inline-flex items-center justify-center cursor-pointer',
        className,
      )}
    >
      {indeterminate ? (
        <span
          className={cn(
            'block rounded-sm bg-neutral-900 dark:bg-neutral-100',
            'transition-all duration-150 ease-out',
            'opacity-100 scale-100 h-0.5 w-3',
          )}
        />
      ) : current ? (
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 20 20"
          fill="currentColor"
          className={cn('h-3 w-3', 'transition-all duration-150 ease-out', 'opacity-100 scale-100')}
          aria-hidden="true"
          focusable="false"
        >
          <path
            fillRule="evenodd"
            d="M16.704 4.153a.75.75 0 0 1 .143 1.052l-8 10.5a.75.75 0 0 1-1.127.075l-4.5-4.5a.75.75 0 0 1 1.06-1.06l3.894 3.893 7.48-9.817a.75.75 0 0 1 1.05-.143Z"
            clipRule="evenodd"
          />
        </svg>
      ) : (
        <span className={cn('block', 'transition-all duration-150 ease-out', 'opacity-0 scale-75 h-3 w-3')} />
      )}
    </button>
  );
}

export default Checkbox;
