import { useLocale } from '@/hooks/useLocale';
import { Badge } from '@/components/ui/Badge';
import { useId, useState } from 'react';
import type { AnalyticsPoint, AnalyticsResponse } from '@/api/types';
import { formatBytes } from './analyticsHelpers';

export function AnalyticsChart({
  title,
  data,
  metric,
  statistic,
  showOffline,
}: {
  title: string;
  data: AnalyticsResponse;
  metric: 'cpu' | 'memory' | 'disk' | 'network';
  statistic: 'average' | 'peak';
  showOffline: boolean;
}) {
  const id = useId();
  const locale = useLocale();
  const [hovered, setHovered] = useState<number | null>(null);
  const points = data.points;
  const value = (point: AnalyticsPoint) =>
    metric === 'network'
      ? statistic === 'peak'
        ? point.rxPeak
        : point.rxRate
      : point[`${metric}${statistic === 'peak' ? 'Max' : 'Avg'}`];
  const secondary = (point: AnalyticsPoint) => (statistic === 'peak' ? point.txPeak : point.txRate);
  const format = (number: number | null) =>
    metric === 'cpu'
      ? number == null
        ? '—'
        : `${number.toFixed(1)}%`
      : `${formatBytes(number)}${metric === 'network' && number != null ? '/s' : ''}`;
  const peak = Math.max(
    0,
    ...points.map((point) =>
      metric === 'network' ? Math.max(point.rxPeak ?? 0, point.txPeak ?? 0) : (point[`${metric}Max`] ?? 0),
    ),
  );
  const count = points.reduce(
    (sum, point) => sum + (value(point) == null ? 0 : metric === 'network' ? point.networkSeconds : point.known),
    0,
  );
  const average = count
    ? points.reduce(
        (sum, point) => sum + (value(point) ?? 0) * (metric === 'network' ? point.networkSeconds : point.known),
        0,
      ) / count
    : null;
  const picked = hovered != null ? points[hovered] : null;
  const displayed = picked ? value(picked) : statistic === 'peak' ? (count ? peak : null) : average;
  const limit =
    metric === 'cpu'
      ? data.limits.cpuPercent
      : metric === 'memory'
        ? data.limits.memoryMb * 1024 ** 2
        : metric === 'disk'
          ? data.limits.diskMb * 1024 ** 2
          : 0;
  const maximum = Math.max(1, peak, limit) * 1.1;
  const x = (at: number) =>
    Math.max(0, Math.min(1000, ((at - data.from + data.intervalMs / 2) / (data.to - data.from)) * 1000));
  const y = (number: number) => 196 - (number / maximum) * 184;
  const segments = (read: (point: AnalyticsPoint) => number | null) => {
    const paths: { d: string; start: number; end: number }[] = [];
    let current: { d: string; start: number; end: number } | null = null;
    for (const point of points) {
      const number = read(point);
      if (number == null) {
        if (current) paths.push(current);
        current = null;
        continue;
      }
      const position = x(point.at);
      if (!current) current = { d: `M${position},${y(number)}`, start: position, end: position };
      else {
        current.d += ` L${position},${y(number)}`;
        current.end = position;
      }
    }
    if (current) paths.push(current);
    return paths;
  };
  const primaryPaths = segments(value);
  const stamp = (at: number) =>
    new Date(at).toLocaleString(locale, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  const position = picked ? x(picked.at) / 10 : 0;
  const marker = picked ?? points.findLast((point) => value(point) != null);
  return (
    <section
      className="min-w-0 overflow-hidden rounded-lg border border-neutral-200 bg-white shadow-xs dark:border-white/10 dark:bg-neutral-900/60 dark:shadow-none"
      aria-label={`${title} history`}
    >
      <div className="flex items-start justify-between gap-3 p-4 pb-1">
        <div>
          <h2 className="text-sm font-medium tracking-tight text-neutral-500 dark:text-neutral-400">{title}</h2>
          <div className="mt-1 text-2xl font-semibold tracking-tight tabular-nums">
            {displayed != null ? format(displayed) : '—'}
          </div>
          <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
            {picked ? stamp(picked.at) : `${statistic === 'peak' ? 'Peak' : 'Average'} in selected range`}
          </p>
        </div>
        <div className="text-right text-xs text-neutral-500 dark:text-neutral-400">
          <p>Peak {count ? format(peak) : '—'}</p>
          {limit > 0 && <p className="mt-1">Current limit {metric === 'cpu' ? `${limit}%` : formatBytes(limit)}</p>}
          {metric === 'network' && <p className="mt-1">Orange: receive · Gray: send</p>}
        </div>
      </div>
      <div className="relative mx-4 mt-4 h-48 sm:h-56">
        <svg
          viewBox="0 0 1000 200"
          preserveAspectRatio="none"
          className="absolute inset-0 size-full overflow-hidden outline-none focus-ring"
          tabIndex={0}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              setHovered(null);
              return;
            }
            if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
            event.preventDefault();
            setHovered((index) =>
              Math.max(
                0,
                Math.min(points.length - 1, (index ?? points.length - 1) + (event.key === 'ArrowLeft' ? -1 : 1)),
              ),
            );
          }}
          onPointerCancel={() => setHovered(null)}
          role="img"
          aria-label={`${title}, ${statistic} values; shaded regions show offline periods and missing data.`}
          onPointerLeave={() => setHovered(null)}
          onPointerMove={(event) => {
            const rect = event.currentTarget.getBoundingClientRect();
            setHovered(
              Math.min(
                points.length - 1,
                Math.max(0, Math.floor(((event.clientX - rect.left) / rect.width) * points.length)),
              ),
            );
          }}
        >
          <defs>
            <linearGradient id={`${id}-fill`} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="var(--color-brand)" stopOpacity=".2" />
              <stop offset="100%" stopColor="var(--color-brand)" stopOpacity=".01" />
            </linearGradient>
            <pattern id={`${id}-gap`} width="9" height="9" patternUnits="userSpaceOnUse">
              <path
                d="M-3 3L3 -3M0 9L9 0M6 12L12 6"
                className="stroke-neutral-400/15 dark:stroke-white/10"
                strokeWidth="1"
              />
            </pattern>
          </defs>
          {[0.25, 0.5, 0.75, 1].map((fraction) => (
            <line
              key={fraction}
              x1={0}
              x2={1000}
              y1={196 - fraction * 184}
              y2={196 - fraction * 184}
              className="stroke-neutral-200/70 dark:stroke-white/[.05]"
              strokeDasharray="3 5"
              vectorEffect="non-scaling-stroke"
            />
          ))}
          {showOffline &&
            data.periods
              .filter((period) => period.state === 'offline' || period.state === 'unknown')
              .map((period) => (
                <rect
                  key={period.id}
                  x={((period.fromAt - data.from) / (data.to - data.from)) * 1000}
                  width={(((period.toAt ?? data.to) - period.fromAt) / (data.to - data.from)) * 1000}
                  y={0}
                  height={200}
                  fill={period.state === 'unknown' ? `url(#${id}-gap)` : 'currentColor'}
                  className="text-neutral-400/10 dark:text-white/[.035]"
                />
              ))}
          {primaryPaths.map((segment) => (
            <path
              key={`area-${segment.start}`}
              d={`${segment.d} L${segment.end},200 L${segment.start},200 Z`}
              fill={`url(#${id}-fill)`}
            />
          ))}
          {metric === 'network' &&
            segments(secondary).map((segment) => (
              <path
                key={`send-${segment.start}`}
                d={segment.d}
                fill="none"
                className="stroke-neutral-400 dark:stroke-neutral-500"
                strokeWidth="1.25"
                vectorEffect="non-scaling-stroke"
              />
            ))}
          {primaryPaths.map((segment) => (
            <path
              key={segment.start}
              d={segment.d}
              fill="none"
              stroke="var(--color-brand)"
              strokeWidth="1.5"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
          ))}
          {picked && (
            <line
              x1={x(picked.at)}
              x2={x(picked.at)}
              y1={0}
              y2={200}
              className="stroke-neutral-400 dark:stroke-neutral-500"
              strokeDasharray="3 4"
              vectorEffect="non-scaling-stroke"
            />
          )}
        </svg>
        {marker && value(marker) != null && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute size-1.5 -translate-x-1/2 -translate-y-1/2 rounded-[2px] bg-brand"
            style={{ left: `${x(marker.at) / 10}%`, top: `${y(value(marker)!) / 2}%` }}
          />
        )}
        {picked && (
          <div
            className="pointer-events-none absolute top-2 z-10 w-44 max-w-full rounded-md border border-neutral-200 bg-white/95 px-3 py-2 text-xs shadow-sm dark:border-white/10 dark:bg-neutral-900/95"
            style={{ left: `clamp(0px, ${position}% - 88px, calc(100% - 176px))` }}
          >
            <p className="font-medium">{stamp(picked.at)}</p>
            <p className="mt-1 text-neutral-500 dark:text-neutral-400">
              {value(picked) != null
                ? `${statistic === 'peak' ? 'Peak' : 'Average'} ${format(value(picked))}`
                : 'No recorded data'}
            </p>
            {metric === 'network' && (
              <p className="mt-1 text-neutral-500 dark:text-neutral-400">Sent {format(secondary(picked))}</p>
            )}
            <p className="mt-1 text-neutral-500 dark:text-neutral-400">
              {picked.known} readings · {Math.round(picked.coverage * 100)}% coverage
            </p>
          </div>
        )}
        {!primaryPaths.length && (
          <div className="pointer-events-none absolute inset-0 grid place-items-center">
            <Badge>No readings in this range</Badge>
          </div>
        )}
      </div>
      <div className="mx-4 flex justify-between gap-3 pb-4 pt-2 text-[10px] text-neutral-400 dark:text-neutral-500">
        {[data.from, (data.from + data.to) / 2, data.to].map((at) => (
          <span key={at}>{stamp(at)}</span>
        ))}
      </div>
    </section>
  );
}
