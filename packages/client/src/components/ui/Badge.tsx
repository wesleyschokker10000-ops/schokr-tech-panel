import type { HTMLAttributes } from 'react';
import { cn } from '@/utils/cn';

type BadgeTone = 'neutral' | 'brand' | 'success' | 'warning' | 'danger';
const tones: Record<BadgeTone, string> = {
  neutral:
    'border-neutral-200 bg-neutral-100 text-neutral-600 dark:border-white/10 dark:bg-white/5 dark:text-neutral-300',
  brand: 'border-brand/20 bg-brand/10 text-brand',
  success:
    'border-emerald-600/15 bg-emerald-600/5 text-emerald-700 dark:border-emerald-400/20 dark:bg-emerald-400/10 dark:text-emerald-300',
  warning:
    'border-amber-600/15 bg-amber-600/5 text-amber-700 dark:border-amber-400/20 dark:bg-amber-400/10 dark:text-amber-300',
  danger: 'border-red-600/15 bg-red-600/5 text-red-700 dark:border-red-400/20 dark:bg-red-400/10 dark:text-red-300',
};
export function Badge({
  tone = 'neutral',
  className,
  ...props
}: HTMLAttributes<HTMLSpanElement> & { tone?: BadgeTone }) {
  return (
    <span
      {...props}
      className={cn(
        'inline-flex max-w-full items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium leading-4 tracking-tight whitespace-nowrap',
        tones[tone],
        className,
      )}
    />
  );
}

/** Machine statuses use sentence case; arbitrary names and acronyms stay untouched in Badge. */
export function StatusBadge({
  status,
  ...props
}: Omit<HTMLAttributes<HTMLSpanElement>, 'children'> & { status: string }) {
  const value = status.trim().toLowerCase().replace(/[_-]+/g, ' ');
  const tone: BadgeTone = ['completed', 'paid', 'active', 'online', 'running', 'successful'].includes(value)
    ? 'success'
    : ['failed', 'error', 'cancelled'].includes(value)
      ? 'danger'
      : ['pending', 'starting', 'stopping', 'installing', 'transferring', 'processing', 'running task'].includes(value)
        ? 'warning'
        : 'neutral';
  return (
    <Badge tone={tone} {...props}>
      {value ? value[0].toUpperCase() + value.slice(1) : 'Unknown'}
    </Badge>
  );
}
