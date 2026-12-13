import { cn } from '@/utils/cn';

export function Switch({
  checked,
  onChange,
  disabled,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        'relative inline-flex cursor-pointer items-center border-none p-0 ring',
        'h-4.5 w-9 rounded-[5px] supports-[corner-shape:squircle]:rounded-[10px] [corner-shape:squircle]',
        'transition-colors duration-150 ease-out motion-reduce:transition-none',
        'focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/50',
        checked ? 'bg-brand ring-brand' : 'bg-neutral-200 ring-neutral-300 dark:bg-neutral-700 dark:ring-neutral-600',
        disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer',
      )}
    >
      <span
        className={cn(
          'absolute top-0 bottom-0 transition-all duration-150 ease-out motion-reduce:transition-none',
          'w-4.5 rounded-[5px] supports-[corner-shape:squircle]:rounded-[10px] [corner-shape:squircle]',
          'shadow-[0_0_1px_0.5px_rgba(0,0,0,0.08),0_1px_2px_rgba(0,0,0,0.12)]',
          checked ? 'left-4.5 bg-white dark:bg-white' : 'left-0 bg-white dark:bg-neutral-800',
        )}
      />
    </button>
  );
}
