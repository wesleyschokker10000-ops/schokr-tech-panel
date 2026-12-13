import { LoadingList } from '@/components/ui/Skeleton';
import { EmptyState } from '@/components/ui/EmptyState';
import React from 'react';
import { ServerStackIcon } from '@heroicons/react/24/outline';
import { ServerRow } from './ServerRow';
import type { UserProfile } from '@/api/client';
import type { DashboardServer } from './types';

export function ServersTable({
  loading,
  servers,
  visibleServers,
  user,
  navigate,
  serverConnMap,
  firstShownAtMap,
  serverStatusMap,
  serverStatsMap,
  statsLoadingMap,
  openMenuId,
  setOpenMenuId,
  setMenuPosition,
  setMenuServer,
}: {
  loading: boolean;
  servers: DashboardServer[];
  visibleServers: DashboardServer[];
  canCreateServers: boolean;
  openCreateModal: () => Promise<void>;
  user: UserProfile | null;
  navigate: (path: string) => void;
  serverConnMap: Record<string, 'connecting' | 'connected' | 'failed'>;
  firstShownAtMap: Record<string, number>;
  serverStatusMap: Record<string, string>;
  serverStatsMap: Record<string, { memoryBytes: number; memoryLimitBytes: number; cpu: number; receivedAt: number }>;
  statsLoadingMap: Record<string, boolean>;
  openMenuId: string | number | null;
  setOpenMenuId: React.Dispatch<React.SetStateAction<string | number | null>>;
  setMenuPosition: (position: { left: number; top: number } | null) => void;
  setMenuServer: (server: DashboardServer | null) => void;
}) {
  return (
    <div className="relative isolate overflow-hidden rounded-lg border border-neutral-200 bg-neutral-100 p-0.5 dark:border-neutral-800 dark:bg-neutral-900/40">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[680px]">
          <colgroup>
            <col style={{ width: '55%' }} />
            <col style={{ width: '35%' }} />
            <col style={{ width: '10%' }} />
          </colgroup>
          <thead className="bg-neutral-100 dark:bg-transparent">
            <tr>
              <th className="px-6 py-2 text-left text-xs font-medium text-neutral-500 dark:text-neutral-400 tracking-tight">
                Name
              </th>
              <th className="pl-3 pr-6 py-2 text-left text-xs font-medium text-neutral-500 dark:text-neutral-400 tracking-tight">
                Last activity
              </th>
              <th className="relative px-6 py-2">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
        </table>
        <div
          className="min-w-[680px] overflow-hidden mt-0.5 rounded-md border border-neutral-200 dark:border-neutral-800 dark:bg-neutral-900"
          onClick={() => {
            setOpenMenuId(null);
            setMenuServer(null);
          }}
        >
          {loading && servers.length === 0 ? (
            <LoadingList label="Loading servers…" />
          ) : visibleServers.length > 0 ? (
            <table className="w-full min-w-[680px]">
              <colgroup>
                <col style={{ width: '55%' }} />
                <col style={{ width: '35%' }} />
                <col style={{ width: '10%' }} />
              </colgroup>
              <tbody className="bg-white dark:bg-neutral-900/50 divide-y divide-neutral-200 dark:divide-neutral-700">
                {visibleServers.map((server) => (
                  <ServerRow
                    key={server.id}
                    server={server}
                    user={user}
                    navigate={navigate}
                    serverConnMap={serverConnMap}
                    firstShownAtMap={firstShownAtMap}
                    serverStatusMap={serverStatusMap}
                    serverStatsMap={serverStatsMap}
                    statsLoadingMap={statsLoadingMap}
                    openMenuId={openMenuId}
                    setOpenMenuId={setOpenMenuId}
                    setMenuPosition={setMenuPosition}
                    setMenuServer={setMenuServer}
                  />
                ))}
              </tbody>
            </table>
          ) : (
            <EmptyState
              embedded
              title="No servers yet"
              description="Create your first server to get started."
              icon={<ServerStackIcon aria-hidden="true" />}
            />
          )}
        </div>
      </div>
    </div>
  );
}
