import React from 'react';
import { ArrowUpRightIcon } from '@heroicons/react/24/outline';
import { useTenants } from '@/providers/TenantProvider';
import { useDataCache } from '@/providers/DataCacheProvider';
import type { ResourceLimits, ResourceUsage } from '@/api/client';

function ServerHeroIcon() {
  return (
    <svg
      viewBox="0 0 440 340"
      className="h-48 w-64 overflow-visible"
      fill="none"
      strokeLinecap="round"
      aria-hidden="true"
    >
      {/* dashed leader lines */}
      <g className="text-neutral-300 dark:text-neutral-600" stroke="currentColor" strokeDasharray="3 4">
        <path d="M116.1 240 L254.7 160 L358.6 220" />
        <path d="M254.7 160 L254.7 40" />
      </g>
      {/* top face + edges */}
      <g
        className="text-neutral-500 dark:text-neutral-400"
        stroke="currentColor"
        strokeWidth="1.25"
        strokeLinejoin="round"
      >
        <path
          d="M220 180 L358.6 100 L254.7 40 L116.1 120 Z"
          fill="white"
          className="fill-neutral-200 dark:fill-neutral-800"
        />
        <path d="M116.1 240 L220 300 L358.6 220" />
        <path d="M220 300 L220 180" />
        <path d="M358.6 220 L358.6 100" />
        <path d="M116.1 240 L116.1 120" />
        <path d="M116.1 120 L220 180 L358.6 100" />
        <path d="M116.1 120 L254.7 40 L358.6 100" />
      </g>
      {/* dimension brackets */}
      <g className="text-neutral-400 dark:text-neutral-500" stroke="currentColor">
        <path d="M110 240 L80 240 M110 120 L80 120" />
        <path d="M88 240 L88 120" />
        <path d="M84 244 L92 236 M84 124 L92 116" />
        <path d="M113.1 241.5 L89.1 255.5 M217 301.5 L193 315.5" />
        <path d="M93.6 253 L197.5 313" />
        <path d="M223 301.5 L247 315.5 M361.6 221.5 L385.6 235.5" />
        <path d="M242.5 313 L381.1 233" />
      </g>
      {/* labels */}
      <g
        className="font-mono text-neutral-600 dark:text-neutral-300"
        fontSize="11"
        fill="currentColor"
        textAnchor="end"
      >
        <text x="74" y="178">
          6 GB
        </text>
        <text x="74" y="192">
          memory
        </text>
        <text transform="matrix(0.866 0.5 0 1 145.6 283)" y="17" textAnchor="middle">
          150% CPU
        </text>
        <text transform="matrix(0.866 -0.5 0 1 311.8 273)" y="17" textAnchor="middle">
          10 GB disk
        </text>
      </g>
      <g transform="matrix(0.866 -0.5 0 1 289.3 205)">
        <text
          textAnchor="middle"
          fontSize="14"
          className="fill-neutral-800 font-medium tracking-tight dark:fill-neutral-100"
        >
          Minecraft server
        </text>
      </g>
    </svg>
  );
}

export function NavBanner() {
  const { selectedTenantId } = useTenants();
  const { cache } = useDataCache();
  const resources = selectedTenantId ? cache.resources[selectedTenantId] : null;

  const usage = React.useMemo(() => {
    if (!resources) return null;
    const pkg: Partial<ResourceLimits> = resources.package || {};
    const extra: Partial<ResourceLimits> = resources.extra || {};
    const used: Partial<ResourceUsage> = resources.used || {};
    const totals = {
      memoryMb: (pkg.memoryMb || 0) + (extra.memoryMb || 0),
      diskMb: (pkg.diskMb || 0) + (extra.diskMb || 0),
      cpuPercent: (pkg.cpuPercent || 0) + (extra.cpuPercent || 0),
      serverSlots: (pkg.serverSlots || 0) + (extra.serverSlots || 0),
    };
    const memoryUsedMb = used.memoryMb || 0;
    const diskUsedMb = used.diskMb || 0;
    const cpuUsedPercent = used.cpuPercent || 0;
    const serversUsed = used.servers || 0;
    return [
      {
        label: 'Memory',
        display: `${memoryUsedMb} / ${totals.memoryMb} MiB`,
        percent: totals.memoryMb > 0 ? Math.round((memoryUsedMb / totals.memoryMb) * 100) : 0,
      },
      {
        label: 'CPU',
        display: `${cpuUsedPercent}% / ${totals.cpuPercent}%`,
        percent: totals.cpuPercent > 0 ? Math.round((cpuUsedPercent / totals.cpuPercent) * 100) : 0,
      },
      {
        label: 'Disk',
        display: `${diskUsedMb} / ${totals.diskMb} MiB`,
        percent: totals.diskMb > 0 ? Math.round((diskUsedMb / totals.diskMb) * 100) : 0,
      },
      {
        label: 'Servers',
        display: `${serversUsed} / ${totals.serverSlots}`,
        percent: totals.serverSlots > 0 ? Math.round((serversUsed / totals.serverSlots) * 100) : 0,
      },
    ];
  }, [resources]);

  return (
    <div className="mx-4">
      <div className="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-6 sm:px-8">
        <h2 className="text-sm font-semibold tracking-tight text-neutral-800 dark:text-neutral-200">Resource usage</h2>
        {usage && (
          <div className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
            {usage.map((stat) => (
              <div key={stat.label} className="min-w-0">
                <div className="mb-1 text-xs font-medium tracking-tight text-neutral-500 dark:text-neutral-400">
                  {stat.label}
                </div>
                <div className="whitespace-nowrap text-sm font-medium tabular-nums text-neutral-700 dark:text-neutral-300">
                  {stat.display}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
      <div className="mx-auto max-w-7xl px-4 pb-6 sm:px-8">
        <div
          role="status"
          className="relative overflow-hidden rounded-md border border-neutral-200 bg-neutral-50 dark:border-neutral-800 dark:bg-neutral-900"
        >
          <div className="flex items-center gap-6 px-5 py-5">
            <div className="min-w-0 flex-1">
              <p className="text-lg font-semibold tracking-tight text-neutral-900 dark:text-neutral-100">
                Server hosting
              </p>
              <p className="mt-1 max-w-md text-sm text-neutral-600 dark:text-neutral-400">
                Bots, games, or whatever you&rsquo;d like - hosted on the cloud. It&rsquo;s free to get started, just
                click create.
              </p>
              <a
                href="/servers"
                target="_blank"
                rel="noreferrer noopener"
                className="mt-3 inline-flex items-center gap-1 rounded-md bg-brand px-3 py-1.5 text-sm font-semibold text-white hover:bg-brand-hover"
              >
                Learn more
                <ArrowUpRightIcon className="h-3.5 w-3.5" />
              </a>
            </div>
            <div className="hidden shrink-0 sm:block">
              <ServerHeroIcon />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
