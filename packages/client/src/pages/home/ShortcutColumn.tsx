import { Badge } from '@/components/ui/Badge';
import React from 'react';
import { Link } from 'react-router-dom';
import type { ServerSummary } from '@/api/client';
import type { RecentPage } from '@/hooks/useRecentPages';
import { ChevronRightIcon, ClockIcon, ServerStackIcon } from '@heroicons/react/24/outline';

interface HomeColumnProps {
  title: string;
  count: number;
  href: string;
  children: React.ReactNode;
  empty?: React.ReactNode;
}

export function HomeColumn({ title, count, href, children, empty }: HomeColumnProps) {
  return (
    <section className="flex flex-col">
      <header className="flex h-8 items-center">
        <Link to={href} className="group flex h-8 items-center gap-1 p-0 pr-1 no-underline">
          <h3 className="text-sm font-medium text-neutral-500 transition-colors group-hover:text-neutral-900 dark:text-neutral-400 dark:group-hover:text-neutral-100">
            {title}
          </h3>
          <Badge>{count}</Badge>
          <ChevronRightIcon className="mt-px h-3 w-3 text-neutral-500 transition-colors group-hover:text-neutral-900 dark:text-neutral-400 dark:group-hover:text-neutral-100" />
        </Link>
      </header>
      {count === 0 ? (
        <p className="py-4 text-sm text-neutral-400 dark:text-neutral-500">{empty}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-neutral-200/70 dark:divide-neutral-800">{children}</ul>
      )}
    </section>
  );
}

export function ServerListRow({ server }: { server: ServerSummary }) {
  return (
    <li>
      <Link
        to={`/server/${server.id}`}
        className="group flex w-full min-w-0 cursor-pointer items-center gap-2 py-4 no-underline"
      >
        <span className="flex h-5 w-5 shrink-0 items-center justify-center text-neutral-600 opacity-60 transition-opacity group-hover:opacity-100 dark:text-neutral-300">
          <ServerStackIcon className="h-5 w-5" />
        </span>
        <p className="flex min-w-0 items-baseline text-base font-medium text-neutral-900 group-hover:underline dark:text-neutral-100">
          <span data-no-i18n className="min-w-0 shrink truncate">
            {server.name}
          </span>
        </p>
        <span className="ml-auto shrink-0">
          <ChevronRightIcon className="h-3.5 w-3.5 text-neutral-400 group-hover:text-neutral-900 dark:text-neutral-500 dark:group-hover:text-neutral-100" />
        </span>
      </Link>
    </li>
  );
}

export function RecentListRow({ page }: { page: RecentPage }) {
  return (
    <li>
      <Link to={page.path} className="group flex w-full min-w-0 cursor-pointer items-center gap-2 py-4 no-underline">
        <span className="flex h-5 w-5 shrink-0 items-center justify-center text-neutral-600 opacity-60 transition-opacity group-hover:opacity-100 dark:text-neutral-300">
          <ClockIcon className="h-5 w-5" />
        </span>
        <p className="flex min-w-0 items-baseline text-base font-medium text-neutral-900 group-hover:underline dark:text-neutral-100">
          <span className="min-w-0 shrink truncate">{page.label}</span>
        </p>
        <span className="ml-auto shrink-0">
          <ChevronRightIcon className="h-3.5 w-3.5 text-neutral-400 group-hover:text-neutral-900 dark:text-neutral-500 dark:group-hover:text-neutral-100" />
        </span>
      </Link>
    </li>
  );
}
