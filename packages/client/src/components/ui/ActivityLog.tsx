import { LoadingList } from './Skeleton';
import { ArrowPathIcon, QueueListIcon } from '@heroicons/react/24/outline';
import { Card } from './Card';
import { Button } from './Button';
import { EmptyState } from './EmptyState';
import { Avatar } from './Avatar';
import { formatTimestamp, formatActionLabel } from '@/utils/audit';

export interface ActivityLogItem {
  id: string;
  action: string;
  createdAt: string;
  actor?: string | null;
  actorEmail?: string | null;
  description?: string | null;
  metadata?: Record<string, unknown> | null;
}

export function ActivityLog({
  title,
  description,
  items,
  loading,
  page,
  totalPages,
  total,
  onPage,
  onRefresh,
}: {
  title: string;
  description: string;
  items: ActivityLogItem[];
  loading: boolean;
  page: number;
  totalPages: number;
  total: number;
  onPage: (page: number) => void;
  onRefresh: () => void;
}) {
  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-neutral-900 dark:text-neutral-100">{title}</h1>
          <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">{description}</p>
        </div>
        <Button variant="ghost" size="sm" onClick={onRefresh} disabled={loading} aria-label="Refresh activity">
          <ArrowPathIcon className={`size-4 ${loading ? 'animate-spin' : ''}`} />
        </Button>
      </div>
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-200 px-5 py-3 dark:border-neutral-800">
          <h2 className="text-sm font-semibold">
            Recent activity <span className="ml-1 font-normal text-neutral-500">({total})</span>
          </h2>
          <div className="flex items-center gap-2 text-xs text-neutral-500">
            <Button
              variant="ghost"
              size="sm"
              disabled={loading || page <= 1}
              onClick={() => onPage(page - 1)}
              aria-label="Previous activity page"
            >
              Previous
            </Button>
            <span className="tabular-nums">
              {page} / {Math.max(1, totalPages)}
            </span>
            <Button
              variant="ghost"
              size="sm"
              disabled={loading || page >= totalPages}
              onClick={() => onPage(page + 1)}
              aria-label="Next activity page"
            >
              Next
            </Button>
          </div>
        </div>
        {loading && !items.length ? (
          <LoadingList label="Loading activity…" />
        ) : !items.length ? (
          <EmptyState
            className="m-3"
            icon={<QueueListIcon />}
            title="No activity yet"
            description="Actions will appear here as they happen."
          />
        ) : (
          <ul className="divide-y divide-neutral-200 dark:divide-neutral-800">
            {items.map((item) => (
              <li key={item.id} className="px-5 py-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-medium text-neutral-900 dark:text-neutral-100">
                    {formatActionLabel(item.action)}
                  </h3>
                  <time
                    dateTime={item.createdAt}
                    title={new Date(item.createdAt).toLocaleString()}
                    className="text-xs tabular-nums text-neutral-500 dark:text-neutral-400"
                  >
                    {formatTimestamp(item.createdAt)}
                  </time>
                </div>
                {item.actor && (
                  <div className="mt-2 flex items-center gap-2 text-sm text-neutral-500 dark:text-neutral-400">
                    <Avatar email={item.actorEmail} username={item.actor} size={28} className="rounded-md" />
                    <span>{item.actor}</span>
                  </div>
                )}
                {item.description && (
                  <p className="mt-2 text-sm text-neutral-500 dark:text-neutral-400">{item.description}</p>
                )}
                {item.metadata && Object.keys(item.metadata).length > 0 && (
                  <details className="mt-2 text-xs text-neutral-500 dark:text-neutral-400">
                    <summary className="cursor-pointer">Details</summary>
                    <pre className="mt-2 overflow-x-auto rounded-md bg-neutral-100 p-3 font-mono dark:bg-neutral-800">
                      {JSON.stringify(item.metadata, null, 2)}
                    </pre>
                  </details>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
