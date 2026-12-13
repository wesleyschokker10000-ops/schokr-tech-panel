import { Skeleton } from '@/components/ui/Skeleton';
import React from 'react';
import { GlobeAltIcon } from '@heroicons/react/24/outline';
import Tooltip from '@/components/ui/Tooltip';
import type { ServerSummary } from '@/api/client';
import { formatMiB, formatPercent } from './formatters';
import type { NodeStats } from './types';

export function ConsoleHeader({
  renderStatusDot,
  serverStatus,
  server,
  ipDisplay,
  nodeInfo,
  nodeStats,
  loadingNodeStats,
  fetchNodeStats,
  getPowerButton,
}: {
  renderStatusDot: (statusRaw: string) => React.ReactNode;
  serverStatus: string;
  server: ServerSummary;
  ipDisplay: string | null;
  nodeInfo: { name: string; fqdn: string } | null;
  nodeStats: NodeStats | null;
  loadingNodeStats: boolean;
  fetchNodeStats: (fqdn: string) => Promise<void>;
  getPowerButton: () => React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
      <div>
        <div className="flex items-center gap-2">
          {renderStatusDot(serverStatus)}
          <h1 className="text-xl font-semibold text-neutral-900 dark:text-neutral-100">{server.name}</h1>
        </div>
        {ipDisplay ? (
          <div className="mt-1 flex items-center gap-2">
            <GlobeAltIcon className="w-4 h-4 text-neutral-500 dark:text-neutral-400" />
            <span className="text-xs text-neutral-900 dark:text-neutral-100">{ipDisplay}</span>
            {nodeInfo?.name && (
              <>
                <span className="text-xs text-neutral-400 dark:text-neutral-500">•</span>
                {nodeInfo.fqdn ? (
                  <Tooltip
                    content={
                      loadingNodeStats ? (
                        <div role="status" aria-label="Loading node statistics" className="min-w-48 space-y-2">
                          <Skeleton className="h-3 w-32" />
                          <Skeleton className="h-3 w-48" />
                          <Skeleton className="h-3 w-40" />
                        </div>
                      ) : nodeStats ? (
                        <div className="space-y-3 min-w-[280px] max-w-[320px]">
                          {/* Node Name & FQDN */}
                          <div className="space-y-1 border-b border-neutral-700 dark:border-neutral-300 pb-2">
                            <div className="font-semibold text-sm">{nodeInfo.name}</div>
                            <div className="text-xs opacity-90">{nodeInfo.fqdn}</div>
                          </div>

                          <div className="space-y-3">
                            {/* CPU */}
                            {nodeStats.cpu && (
                              <div className="space-y-1">
                                <div className="text-xs font-semibold opacity-90">CPU</div>
                                <div className="text-xs opacity-75">{nodeStats.cpu.model || 'Unknown'}</div>
                                <div className="text-xs opacity-75">
                                  {nodeStats.cpu.threads || 0} threads • {nodeStats.cpu.freq_mhz || 0} MHz
                                </div>
                                <div className="text-xs">
                                  Usage:{' '}
                                  {(() => {
                                    const used = nodeStats.cpu?.used || 0;
                                    return used.toFixed(1);
                                  })()}
                                  %
                                </div>
                              </div>
                            )}

                            {/* Memory */}
                            {nodeStats.memory && (
                              <div className="space-y-1">
                                <div className="text-xs font-semibold opacity-90">Memory</div>
                                <div className="text-xs">
                                  {formatMiB(nodeStats.memory.used || 0)} / {formatMiB(nodeStats.memory.total || 0)}
                                </div>
                                <div className="text-xs opacity-75">
                                  {formatPercent(nodeStats.memory.used || 0, nodeStats.memory.total || 1)} used
                                </div>
                                {(nodeStats.memory.swap_total ?? 0) > 0 && (
                                  <div className="text-xs opacity-60">
                                    Swap: {formatMiB(nodeStats.memory.swap_used || 0)} /{' '}
                                    {formatMiB(nodeStats.memory.swap_total || 0)}
                                  </div>
                                )}
                              </div>
                            )}

                            {/* Disk */}
                            {nodeStats.disk && (
                              <div className="space-y-1">
                                <div className="text-xs font-semibold opacity-90">Disk</div>
                                <div className="text-xs">
                                  {formatMiB(nodeStats.disk.used || 0)} / {formatMiB(nodeStats.disk.total || 0)}
                                </div>
                                <div className="text-xs opacity-75">
                                  {formatPercent(nodeStats.disk.used || 0, nodeStats.disk.total || 1)} used
                                </div>
                              </div>
                            )}

                            {/* System Info */}
                            {nodeStats.system && (
                              <div className="space-y-1 pt-2 border-t border-neutral-700 dark:border-neutral-300">
                                <div className="text-xs font-semibold opacity-90">System</div>
                                <div className="text-xs opacity-75">{nodeStats.system.os || 'Unknown'}</div>
                                <div className="text-xs opacity-75">
                                  Load: {nodeStats.system.load_1?.toFixed(2) || '0.00'} /{' '}
                                  {nodeStats.system.load_5?.toFixed(2) || '0.00'} /{' '}
                                  {nodeStats.system.load_15?.toFixed(2) || '0.00'}
                                </div>
                                {nodeStats.daemon && (
                                  <div className="text-xs opacity-60">
                                    {nodeStats.daemon.servers_running || 0} running •{' '}
                                    {nodeStats.daemon.servers_total || 0} total
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      ) : (
                        <div className="text-xs opacity-75">Stats unavailable</div>
                      )
                    }
                    placement="bottom"
                  >
                    <span
                      className="text-xs text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 cursor-pointer transition-colors"
                      onMouseEnter={() => nodeInfo.fqdn && fetchNodeStats(nodeInfo.fqdn)}
                    >
                      {nodeInfo.name}
                    </span>
                  </Tooltip>
                ) : (
                  <span className="text-xs text-neutral-600 dark:text-neutral-400">{nodeInfo.name}</span>
                )}
              </>
            )}
          </div>
        ) : null}
      </div>
      <div className="flex w-full sm:w-auto items-center gap-2 flex-wrap">{getPowerButton()}</div>
    </div>
  );
}
