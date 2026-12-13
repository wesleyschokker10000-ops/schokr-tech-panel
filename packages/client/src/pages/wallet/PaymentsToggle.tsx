import React from 'react';
import { cn } from '@/utils/cn';

export const PaymentsToggle: React.FC<{
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
}> = ({ checked, onChange, disabled }) => {
  return (
    <button
      type="button"
      aria-pressed={checked}
      aria-label="Toggle payments"
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        'inline-flex h-6 w-11 rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-neutral-400',
        checked ? 'bg-brand' : 'bg-neutral-300 dark:bg-neutral-600',
        disabled && 'opacity-60 cursor-not-allowed',
      )}
    >
      <span
        className={cn(
          'inline-block h-5 w-5 rounded-full bg-white shadow transform transition-transform m-0.5',
          checked ? 'translate-x-5' : 'translate-x-0',
        )}
      />
    </button>
  );
};
