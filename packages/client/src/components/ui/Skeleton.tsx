import type { HTMLAttributes } from 'react';
import { cn } from '@/utils/cn';
import { Card } from './Card';

/** Decorative placeholder. Put an accessible loading label on its surrounding region. */
export function Skeleton({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div {...props} aria-hidden="true" className={cn('skeleton shimmer-bar', className)} />;
}

export function LoadingField({ label = 'Loading choices…' }: { label?: string }) {
  return (
    <div role="status" aria-busy="true">
      <span className="sr-only">{label}</span>
      <Skeleton className="h-8 w-full rounded-md" />
    </div>
  );
}

export function LoadingList({ label = 'Loading items…', rows = 5 }: { label?: string; rows?: number }) {
  return (
    <div role="status" aria-busy="true" className="divide-y divide-neutral-200 dark:divide-white/5">
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} aria-hidden="true" className="flex items-center gap-3 px-4 py-4">
          <Skeleton className="size-8 shrink-0 rounded-md" />
          <div className="min-w-0 flex-1 space-y-2">
            <Skeleton className="h-3.5 w-2/5 max-w-64" />
            <Skeleton className="h-3 w-3/5 max-w-80" />
          </div>
          <Skeleton className="h-5 w-16 shrink-0 rounded-md" />
        </div>
      ))}
    </div>
  );
}

export function LoadingCards({ label = 'Loading items…', count = 3 }: { label?: string; count?: number }) {
  return (
    <div role="status" aria-busy="true" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      <span className="sr-only">{label}</span>
      {Array.from({ length: count }, (_, index) => (
        <Card key={index} className="space-y-4 p-5" aria-hidden="true">
          <Skeleton className="h-4 w-1/2" />
          <Skeleton className="h-7 w-1/3" />
          <Skeleton className="h-3 w-4/5" />
        </Card>
      ))}
    </div>
  );
}

export type LoadingLayout = 'form' | 'table' | 'cards' | 'console' | 'charts' | 'editor';
export function PageSkeleton({ title, layout = 'form' }: { title?: string; layout?: LoadingLayout }) {
  return (
    <div className="space-y-6" role="status" aria-busy="true">
      <span className="sr-only">Loading {title?.toLowerCase() ?? 'page'}…</span>
      <div className="space-y-2">
        {title ? (
          <h1 className="text-xl font-semibold tracking-tight text-neutral-900 dark:text-neutral-100">{title}</h1>
        ) : (
          <Skeleton className="h-7 w-48" />
        )}
        <Skeleton className="h-4 w-3/4 max-w-lg" />
      </div>
      {layout === 'cards' ? (
        <LoadingCards count={6} />
      ) : layout === 'table' ? (
        <Card className="overflow-hidden">
          <div className="p-4">
            <Skeleton className="h-8 w-48" />
          </div>
          <LoadingList />
        </Card>
      ) : layout === 'console' ? (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(280px,0.45fr)]">
          <Card className="flex min-h-96 flex-col justify-between p-4">
            <div className="space-y-3">
              {[80, 65, 75, 50, 60].map((width) => (
                <Skeleton key={width} className="h-3" style={{ width: `${width}%` }} />
              ))}
            </div>
            <Skeleton className="h-8 w-full" />
          </Card>
          <div className="grid grid-cols-2 gap-3">
            {Array.from({ length: 4 }, (_, i) => (
              <Card key={i} className="space-y-4 p-4">
                <Skeleton className="h-3 w-16" />
                <Skeleton className="h-6 w-20" />
                <Skeleton className="h-20 w-full" />
              </Card>
            ))}
          </div>
        </div>
      ) : layout === 'charts' ? (
        <>
          <LoadingCards count={3} />
          {[0, 1].map((i) => (
            <Card key={i} className="space-y-5 p-5">
              <Skeleton className="h-4 w-32" />
              <Skeleton className="h-48 w-full" />
            </Card>
          ))}
        </>
      ) : layout === 'editor' ? (
        <Card className="min-h-[60vh] space-y-3 p-5">
          {Array.from({ length: 12 }, (_, i) => (
            <Skeleton key={i} className="h-3" style={{ width: `${35 + (i % 4) * 15}%` }} />
          ))}
        </Card>
      ) : (
        <>
          {[0, 1].map((index) => (
            <Card key={index} className="space-y-5 p-5">
              <Skeleton className="h-5 w-40" />
              <div className="grid gap-5 sm:grid-cols-2">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="space-y-2">
                    <Skeleton className="h-3 w-24" />
                    <Skeleton className="h-8 w-full rounded-md" />
                  </div>
                ))}
              </div>
            </Card>
          ))}
        </>
      )}
    </div>
  );
}

/** Used by both lazy route boundaries and page data loading to avoid spinner flashes. */
export function routeLoadingLayout(pathname: string): LoadingLayout {
  if (/\/files\/edit\/?$/.test(pathname)) return 'editor';
  if (/\/server\/[^/]+\/?$|\/console\/?$/.test(pathname)) return 'console';
  if (/\/(analytics|home)\/?$/.test(pathname)) return 'charts';
  if (/\/(files|backups|network|schedules|activity|logs|servers)\/?$/.test(pathname)) return 'table';
  if (/\/(store|snapshots|plugins|mods|software|rewards|wallet)\/?$/.test(pathname)) return 'cards';
  return 'form';
}
