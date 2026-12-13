import type { ReactNode } from 'react';
import { InboxIcon } from '@heroicons/react/24/outline';
import { PlaceholderPattern } from './PlaceholderPattern';
import { cn } from '@/utils/cn';

export function EmptyState({
  title,
  description,
  icon,
  children,
  className,
  embedded = false,
}: {
  title: string;
  description?: string;
  icon?: ReactNode;
  children?: ReactNode;
  className?: string;
  embedded?: boolean;
}) {
  return (
    <div
      className={cn(
        'relative isolate overflow-hidden bg-neutral-50 px-5 py-12 text-center dark:bg-neutral-900',
        !embedded && 'rounded-lg border border-neutral-200 dark:border-neutral-800',
        className,
      )}
    >
      <div className="relative isolate overflow-hidden mx-auto mb-4 grid size-12 place-items-center rounded-lg border border-neutral-200 bg-white text-neutral-500 shadow-xs dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-400 [&>.empty-state-icon>svg]:size-6">
        <PlaceholderPattern className="pointer-events-none absolute inset-0 -z-10 h-full w-full stroke-neutral-300/60 dark:stroke-white/[.08]" />
        <span className="empty-state-icon">{icon ?? <InboxIcon aria-hidden="true" />}</span>
      </div>
      <h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">{title}</h3>
      {description && (
        <p className="mx-auto mt-1 max-w-md text-sm text-neutral-500 dark:text-neutral-400">{description}</p>
      )}
      {children && <div className="mt-4 flex flex-wrap items-center justify-center gap-2">{children}</div>}
    </div>
  );
}
