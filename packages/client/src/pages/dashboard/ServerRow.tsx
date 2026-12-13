import React from 'react';
import { Button } from '@/components/ui/Button';
import Spinner from '@/components/ui/Spinner';
import { Avatar } from '@/components/ui/Avatar';
import { EllipsisVerticalIcon } from '@heroicons/react/24/outline';
import Tooltip from '@/components/ui/Tooltip';
import { formatRelativeTime, bytesToGiB, formatToTwo, renderStatusDot } from './helpers';
import type { UserProfile } from '@/api/client';
import type { DashboardServer } from './types';
import { useProduct } from '@/providers/AppProvider';

const renderStatusTooltipContent = (
  serverId: string,
  server: DashboardServer,
  serverStatusMap: Record<string, string>,
  serverStatsMap: Record<string, { memoryBytes: number; memoryLimitBytes: number; cpu: number; receivedAt: number }>,
  statsLoadingMap: Record<string, boolean>,
) => {
  const statusLower = (serverStatusMap[serverId] || 'unknown').toString().toLowerCase();
  const stats = serverStatsMap[serverId];
  const showShimmer = statsLoadingMap[serverId];
  const totalGiB = server?.memoryMb
    ? Math.max(0, server.memoryMb / 1024)
    : stats?.memoryLimitBytes
      ? bytesToGiB(stats.memoryLimitBytes)
      : 0;
  const usedGiB = stats ? bytesToGiB(stats.memoryBytes) : 0;
  const cpuPercent = stats ? Number(stats.cpu) : NaN;
  return (
    <div className="min-w-[220px]">
      <div className="font-semibold mb-1">Server is {statusLower}</div>
      <div className="text-xs text-neutral-200/90 dark:text-neutral-800/90">
        <div className="flex items-center gap-1">
          <span>Memory usage:</span>
          {showShimmer ? (
            <span className="inline-block align-middle rounded-sm h-[12px] w-10 bg-gradient-to-br from-white/60 to-white/20 dark:from-white/20 dark:to-white/5 animate-[pulse_0.7s_ease-in-out_infinite]" />
          ) : (
            <span className="tabular-nums">{formatToTwo(usedGiB)}</span>
          )}
          <span>/</span>
          <span className="tabular-nums">{formatToTwo(totalGiB)}</span>
          <span>GiB</span>
        </div>
        <div className="flex items-center gap-1 mt-0.5">
          <span>CPU usage:</span>
          {showShimmer ? (
            <span className="inline-block align-middle rounded-sm h-[12px] w-12 bg-gradient-to-br from-white/60 to-white/20 dark:from-white/20 dark:to-white/5 animate-[pulse_0.7s_ease-in-out_infinite]" />
          ) : (
            <span className="tabular-nums">{isNaN(cpuPercent) ? '0.00' : cpuPercent.toFixed(2)}%</span>
          )}
        </div>
      </div>
    </div>
  );
};

export function ServerRow({
  server,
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
  server: DashboardServer;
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
  const { branding } = useProduct();
  const conn = serverConnMap[server.id] || 'connecting';
  const isConnecting = conn === 'connecting';
  const ageMs = Date.now() - (firstShownAtMap[server.id] || Date.now());
  const hasAnyStatus = typeof serverStatusMap[server.id] === 'string' && serverStatusMap[server.id] !== '';
  const isFailed = conn === 'failed' && !hasAnyStatus && ageMs > 5000;
  return (
    <tr
      className="relative hover:bg-neutral-50 dark:hover:bg-neutral-800/50 cursor-pointer transition-colors"
      onClick={() => {
        if (!isConnecting && !isFailed) navigate(`/server/${server.id}`);
      }}
    >
      <td className="px-6 py-4 whitespace-nowrap">
        <div className="text-sm font-medium text-neutral-900 dark:text-neutral-100 flex items-center gap-2">
          <span data-no-i18n className="truncate">
            {server.name}
          </span>
          <Tooltip
            content={renderStatusTooltipContent(server.id, server, serverStatusMap, serverStatsMap, statsLoadingMap)}
          >
            <span onClick={(e) => e.stopPropagation()} className="inline-flex items-center justify-center h-5 w-5">
              {renderStatusDot(serverStatusMap[server.id])}
            </span>
          </Tooltip>
        </div>
        <div className="mt-0.5 inline-flex items-center gap-1 text-xs text-neutral-600 dark:text-neutral-400">
          {(() => {
            const stats = serverStatsMap[server.id];
            const showShimmer = statsLoadingMap[server.id];
            const totalGiB = server?.memoryMb
              ? Math.max(0, server.memoryMb / 1024)
              : stats?.memoryLimitBytes
                ? bytesToGiB(stats.memoryLimitBytes)
                : 0;
            const usedGiB = stats ? bytesToGiB(stats.memoryBytes) : 0;
            const totalCores = Math.max(0, (server?.cpuPercent ?? 0) / 100);
            const cpuPercent = stats ? Number(stats.cpu) : NaN;
            return (
              <>
                {showShimmer ? (
                  <span className="inline-block align-middle rounded-sm h-[12px] w-10 bg-gradient-to-br from-neutral-300/60 to-neutral-200/30 dark:from-white/20 dark:to-white/5 animate-[pulse_0.7s_ease-in-out_infinite]" />
                ) : (
                  <span className="tabular-nums">{formatToTwo(usedGiB)}</span>
                )}
                <span>of</span>
                <span className="tabular-nums">{formatToTwo(totalGiB)}</span>
                <span>GiB memory usage</span>
                <span className="w-1 h-1 rounded-full bg-neutral-300 dark:bg-neutral-700 mx-1" />
                {showShimmer ? (
                  <span className="inline-block align-middle rounded-sm h-[12px] w-12 bg-gradient-to-br from-neutral-300/60 to-neutral-200/30 dark:from-white/20 dark:to-white/5 animate-[pulse_0.7s_ease-in-out_infinite]" />
                ) : (
                  <span className="tabular-nums">{isNaN(cpuPercent) ? '0.00' : cpuPercent.toFixed(2)}%</span>
                )}
                <span>CPU usage</span>
                <span className="text-neutral-500 dark:text-neutral-400">
                  (of {Number.isInteger(totalCores) ? totalCores : formatToTwo(totalCores)} cores)
                </span>
              </>
            );
          })()}
        </div>
      </td>
      <td className="pl-3 pr-6 py-4 whitespace-nowrap">
        {(() => {
          const activity = server.lastActivity;
          const actor = activity?.actor;
          const updatedAt = activity?.createdAt || server.createdAt;
          const isYou = !!(user && actor?.id === user.id);
          const displayName = isYou ? 'You' : actor?.username || actor?.email || (activity ? 'System' : 'Created');
          const email = isYou ? user?.email : actor?.email;
          const avatarUrl = isYou ? user?.avatarUrl || null : actor?.avatarUrl || null;
          return (
            <div className="flex items-center gap-2" title={activity?.action.replace(/:/g, ' · ') || 'Server created'}>
              <Avatar
                email={email}
                username={displayName}
                imageUrl={avatarUrl}
                size={28}
                className="rounded-md"
                fallbackClassName="bg-neutral-200 dark:bg-neutral-800"
                fallbackTextClassName="text-neutral-700 dark:text-neutral-200"
              />
              <div className="flex items-center gap-2 text-sm">
                <span data-no-i18n className="text-neutral-900 dark:text-neutral-100 font-medium">
                  {displayName}
                </span>
                <span className="w-1 h-1 rounded-full bg-neutral-300 dark:bg-neutral-700" />
                <span className="text-neutral-500 dark:text-neutral-400 tabular-nums">
                  {formatRelativeTime(updatedAt)}
                </span>
              </div>
            </div>
          );
        })()}
      </td>
      <td className="px-6 py-4 whitespace-nowrap text-right text-sm font-medium">
        <div className="relative flex items-center justify-end gap-2">
          <Button
            variant="ghost"
            size="sm"
            className="text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100"
            onClick={(e) => {
              e.stopPropagation();
              const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
              const menuWidth = 192;
              const padding = 8;
              const left = Math.min(window.innerWidth - padding - menuWidth, Math.max(padding, rect.left));
              const top = Math.min(window.innerHeight - padding - 10, Math.max(padding, rect.bottom + 8));
              setMenuPosition({ left, top });
              setMenuServer(server);
              setOpenMenuId((prev) => (prev === server.id ? null : server.id));
            }}
            aria-haspopup="menu"
            aria-expanded={openMenuId === server.id}
            aria-label="Open server actions"
          >
            <EllipsisVerticalIcon className="w-5 h-5" />
          </Button>
        </div>
      </td>
      <td className="absolute inset-0 px-6 py-4 pointer-events-none" aria-hidden>
        <div
          className={`absolute inset-0 flex items-center justify-center transition-all duration-150 ease-out ${isFailed ? 'bg-orange-100/70 dark:bg-orange-900/10 ring-1 ring-orange-300/25 dark:ring-orange-700/25' : 'bg-white/10 dark:bg-neutral-900/10'} ${isConnecting || isFailed ? 'opacity-100 backdrop-blur-[4px] z-10' : 'opacity-0 backdrop-blur-0 -z-10'}`}
        >
          <div className="relative text-center w-full h-full">
            <div
              className={`absolute inset-0 grid place-items-center transition-all duration-150 ease-out ${isConnecting ? 'opacity-100 scale-100' : 'opacity-0 scale-95 pointer-events-none'}`}
            >
              <div className="flex items-center justify-center gap-2">
                <Spinner size="sm" />
                <span className="text-sm font-medium text-neutral-800 dark:text-neutral-100">Connecting</span>
              </div>
            </div>
            <div
              className={`absolute inset-0 grid place-items-center transition-all duration-150 ease-out ${isFailed ? 'opacity-100 scale-100' : 'opacity-0 scale-95 pointer-events-none'}`}
            >
              <div>
                <div className="text-sm font-semibold text-orange-800 dark:text-orange-200">
                  Your server{' '}
                  <span data-no-i18n className="font-bold">
                    {server.name}
                  </span>{' '}
                  is unavailable right now.
                </div>
                <div className="mt-1 text-xs text-orange-900/60 dark:text-orange-200/60 px-2">
                  We're sorry, something's wrong and we couldn't connect to the node running your server.{' '}
                  {branding.legal?.statusUrl ? (
                    <>
                      Check out the{' '}
                      <a
                        href={branding.legal.statusUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="underline"
                        onClick={(e) => e.stopPropagation()}
                      >
                        status page
                      </a>
                      .
                    </>
                  ) : (
                    'Please try again in a moment.'
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </td>
    </tr>
  );
}
