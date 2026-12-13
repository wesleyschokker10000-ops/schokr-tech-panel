import { GlobeAltIcon } from '@heroicons/react/24/outline';
import { Skeleton, LoadingField } from '@/components/ui/Skeleton';
import React, { useState } from 'react';
import type { SelectOption } from '@/components/ui/Select';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/Tabs';
import { locationRegion, locationFlag, locationRegionOrder } from './locationRegions';
import { Tooltip } from '@/components/ui/Tooltip';
import { NodeStats, WizardFormData, WizardNode } from './types';
import { parseNodeName, formatBytes, formatPercent, getLoadLevel } from './helpers';

interface StageLocationProps {
  plusLocations?: string[];
  hasPlus?: boolean;
  onUpgrade?: () => void;
  formData: WizardFormData;
  setFormData: React.Dispatch<React.SetStateAction<WizardFormData>>;
  locationOptions: SelectOption[];
  selectedLocation: { slug: string; name: string } | undefined;
  isLoadingNodes: boolean;
  nodes: WizardNode[];
  nodeStats: Record<number, NodeStats>;
  loadingStats: Record<number, boolean>;
  fetchNodeStats: (node: { id: number; fqdn: string }) => Promise<void>;
}

const NO_PLUS_LOCATIONS: string[] = [];

export function StageLocation({
  plusLocations = NO_PLUS_LOCATIONS,
  hasPlus = false,
  onUpgrade,
  formData,
  setFormData,
  locationOptions,
  selectedLocation,
  isLoadingNodes,
  nodes,
  nodeStats,
  loadingStats,
  fetchNodeStats,
}: StageLocationProps) {
  const availableLocations = locationOptions
    .filter((option) => option.value && !option.disabled)
    .toSorted(
      (a, b) =>
        locationRegionOrder.indexOf(locationRegion(a.value)) - locationRegionOrder.indexOf(locationRegion(b.value)),
    );
  const regions = ['All locations', 'North America', 'Europe', 'Asia Pacific'];
  if (availableLocations.some((option) => locationRegion(option.value) === 'Other locations'))
    regions.push('Other locations');
  const [region, setRegion] = useState('All locations');
  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm font-medium text-neutral-900 dark:text-neutral-100">Location</p>
        <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">Choose where your server runs.</p>
        <Tabs
          defaultValue={region}
          value={region}
          onValueChange={(nextRegion) => {
            setRegion(nextRegion);
            // Keep the selection visible, so Review always matches the chosen region.
            if (nextRegion !== 'All locations' && locationRegion(formData.location) !== nextRegion) {
              const first = availableLocations.find((option) => locationRegion(option.value) === nextRegion);
              if (!first || !plusLocations.includes(first.value) || hasPlus)
                setFormData((previous) => ({ ...previous, location: first?.value ?? '' }));
            }
          }}
          className="mt-4"
        >
          <div className="max-w-full overflow-x-auto pb-1 no-scrollbar">
            <TabsList className="w-max">
              {regions.map((item) => (
                <TabsTrigger key={item} value={item} className="shrink-0 whitespace-nowrap px-3 text-sm">
                  {item}
                </TabsTrigger>
              ))}
            </TabsList>
          </div>
          {regions.map((item) => {
            const options = availableLocations.filter(
              (option) => item === 'All locations' || locationRegion(option.value) === item,
            );
            return (
              <TabsContent key={item} value={item} className="mt-4">
                {options.length ? (
                  <div
                    role="radiogroup"
                    aria-label="Server location"
                    className="grid grid-cols-1 min-[380px]:grid-cols-2 gap-3"
                  >
                    {options.map((option) => {
                      const parts = option.label.split(',').map((part) => part.trim());
                      const country = parts.length > 1 ? parts[parts.length - 1] : option.label;
                      const city = parts.length > 1 ? parts.slice(0, -1).join(', ') : '';
                      const flag = locationFlag(option.value);
                      return (
                        <label key={option.value} className="relative cursor-pointer">
                          <input
                            type="radio"
                            name="wizard-location"
                            value={option.value}
                            checked={formData.location === option.value}
                            onChange={() => {
                              if (plusLocations.includes(option.value) && !hasPlus) onUpgrade?.();
                              else setFormData((previous) => ({ ...previous, location: option.value }));
                            }}
                            className="peer sr-only"
                          />
                          <span className="flex h-full min-h-20 items-center gap-3 rounded-lg border border-neutral-200 bg-white px-3 py-3 shadow-sm transition-colors peer-checked:border-neutral-500 peer-checked:bg-neutral-100 peer-focus-visible:ring-2 peer-focus-visible:ring-brand dark:border-neutral-700 dark:bg-neutral-800 dark:shadow-none dark:peer-checked:border-neutral-400 dark:peer-checked:bg-neutral-700/70">
                            {flag ? (
                              <img
                                src={flag}
                                alt=""
                                aria-hidden="true"
                                width={32}
                                height={32}
                                className="h-8 w-8 shrink-0 object-contain"
                              />
                            ) : option.flag ? (
                              <span
                                aria-hidden="true"
                                className="block h-8 w-8 shrink-0 [&>svg]:h-full [&>svg]:w-full"
                                dangerouslySetInnerHTML={{ __html: option.flag }}
                              />
                            ) : (
                              <span
                                aria-hidden="true"
                                className="grid h-8 w-8 shrink-0 place-items-center text-neutral-400"
                              >
                                <GlobeAltIcon className="h-6 w-6" />
                              </span>
                            )}
                            <span className="min-w-0 flex-1">
                              <span className="block [overflow-wrap:anywhere] text-sm font-semibold tracking-tight text-neutral-900 dark:text-neutral-100">
                                {country}
                                {plusLocations.includes(option.value) && (
                                  <span className="ml-2 text-xs font-semibold text-brand">Plus</span>
                                )}
                              </span>
                              {city && (
                                <span className="mt-0.5 block [overflow-wrap:anywhere] text-xs text-neutral-500 dark:text-neutral-400">
                                  {city}
                                </span>
                              )}
                            </span>
                            <span
                              aria-hidden="true"
                              className={`h-3.5 w-3.5 shrink-0 rounded-full border ${formData.location === option.value ? 'border-[4px] border-brand bg-white dark:bg-neutral-900' : 'border-neutral-300 dark:border-neutral-600'}`}
                            />
                          </span>
                        </label>
                      );
                    })}
                  </div>
                ) : (
                  <p className="py-6 text-sm text-neutral-500 dark:text-neutral-400">
                    No locations are currently available in this region.
                  </p>
                )}
              </TabsContent>
            );
          })}
        </Tabs>
        {formData.location && selectedLocation && (
          <div className="mt-4 space-y-2">
            <p className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
              Nodes available in this location
            </p>
            {isLoadingNodes ? (
              <LoadingField label="Loading available nodes…" />
            ) : nodes.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {nodes.map((node) => {
                  const parsed = parseNodeName(node.name);
                  const stats = nodeStats[node.id];
                  const isLoading = loadingStats[node.id];

                  const tooltipContent = (
                    <div className="space-y-3 min-w-[280px] max-w-[320px]">
                      {/* Node Name & FQDN */}
                      <div className="space-y-1 border-b border-neutral-700 dark:border-neutral-300 pb-2">
                        <div className="font-semibold text-sm">{node.name}</div>
                        <div className="text-xs opacity-90">{node.fqdn}</div>
                      </div>

                      {isLoading ? (
                        <div role="status" aria-label="Loading node statistics" className="min-w-48 space-y-2">
                          <Skeleton className="h-3 w-32" />
                          <Skeleton className="h-3 w-48" />
                          <Skeleton className="h-3 w-40" />
                        </div>
                      ) : stats ? (
                        <div className="space-y-3">
                          {/* CPU usage */}
                          {stats.stats?.cpu && (
                            <div className="space-y-1">
                              <div className="text-xs font-semibold opacity-90">CPU</div>
                              <div className="text-xs">
                                Usage:{' '}
                                {(() => {
                                  const used = stats.stats.cpu.used || 0;
                                  return used.toFixed(1);
                                })()}
                                %
                              </div>
                            </div>
                          )}

                          {/* Memory */}
                          {stats.stats?.memory && (
                            <div className="space-y-1">
                              <div className="text-xs font-semibold opacity-90">Memory</div>
                              <div className="text-xs">
                                {formatBytes(stats.stats.memory.used || 0)} /{' '}
                                {formatBytes(stats.stats.memory.total || 0)}
                              </div>
                              <div className="text-xs opacity-75">
                                {formatPercent(stats.stats.memory.used || 0, stats.stats.memory.total || 1)} used
                              </div>
                            </div>
                          )}

                          {/* Disk */}
                          {stats.stats?.disk && (
                            <div className="space-y-1">
                              <div className="text-xs font-semibold opacity-90">Disk</div>
                              <div className="text-xs">
                                {formatBytes(stats.stats.disk.used || 0)} / {formatBytes(stats.stats.disk.total || 0)}
                              </div>
                              <div className="text-xs opacity-75">
                                {formatPercent(stats.stats.disk.used || 0, stats.stats.disk.total || 1)} used
                              </div>
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="text-xs opacity-75">Stats unavailable</div>
                      )}
                    </div>
                  );

                  const loadInfo = stats
                    ? getLoadLevel(stats)
                    : { level: 'unknown' as const, message: 'Stats not loaded' };
                  const loadColor =
                    loadInfo.level === 'high'
                      ? 'bg-red-500'
                      : loadInfo.level === 'medium'
                        ? 'bg-orange-500'
                        : loadInfo.level === 'low'
                          ? 'bg-emerald-500'
                          : 'bg-neutral-400 dark:bg-neutral-500';

                  return (
                    <Tooltip key={node.id} content={tooltipContent} placement="bottom">
                      <div
                        className="relative inline-flex flex-col items-start rounded-lg w-13 h-13 p-2 px-3 bg-neutral-100 dark:bg-neutral-800 transition-colors cursor-pointer"
                        style={{ fontFamily: 'IBM Plex Mono, monospace' }}
                        onMouseEnter={() => fetchNodeStats(node)}
                      >
                        <div className="text-sm text-neutral-700 dark:text-neutral-300 leading-tight">
                          {parsed.code}
                        </div>
                        {parsed.number && (
                          <div className="text-sm font-medium text-neutral-900 dark:text-neutral-100 leading-tight mt-0.5">
                            {parsed.number}
                          </div>
                        )}
                        {/* Load indicator in bottom right */}
                        <Tooltip content={loadInfo.message} placement="top">
                          <div
                            className={`absolute bottom-0 right-0 w-2.5 h-2.5 ${loadColor} transition-colors rounded-tl rounded-br-lg`}
                            style={{
                              backgroundImage: `
                                                                repeating-linear-gradient(45deg, transparent, transparent 1px, rgba(0,0,0,0.1) 1px, rgba(0,0,0,0.1) 2px),
                                                                repeating-linear-gradient(-45deg, transparent, transparent 1px, rgba(255,255,255,0.1) 1px, rgba(255,255,255,0.1) 2px)
                                                            `,
                            }}
                          />
                        </Tooltip>
                      </div>
                    </Tooltip>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                No available nodes found for this location
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
