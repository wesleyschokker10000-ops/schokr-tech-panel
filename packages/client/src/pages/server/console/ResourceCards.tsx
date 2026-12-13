import { Badge } from '@/components/ui/Badge';
import { useEffect, useId, useState } from 'react';
import type { ServerStats, ServerResources } from './types';
import { addResourceSample, type ResourceSample } from './resourceHistory';
import { useAnimatedResourceHistory, type ChartFrame } from './useAnimatedResourceHistory';

type Metric = 'memory' | 'cpu' | 'disk' | 'rx';
const WIDTH = 320;
const HEIGHT = 100;
const x = (position: number) => 4 + (position / 59) * (WIDTH - 8);

function MetricCard({
  title,
  samples,
  frame,
  metric,
  format,
  capacity,
  capacityLabel,
  secondary,
}: {
  title: string;
  samples: ResourceSample[];
  frame: ChartFrame;
  metric: Metric;
  format: (value: number) => string;
  capacity?: number;
  capacityLabel?: string;
  secondary?: boolean;
}) {
  const gradientId = useId();
  const [hovered, setHovered] = useState<number | null>(null);
  const selected = samples[hovered ?? samples.length - 1];
  const current = selected?.[metric];
  const max = Math.max(1, capacity ?? 0, frame.maxima[metric === 'rx' ? 'network' : metric]) * 1.08;
  const y = (value: number) => HEIGHT - 4 - (value / max) * (HEIGHT - 12);
  const points = (key: Metric | 'tx') =>
    frame.samples.flatMap((sample) => (sample[key] == null ? [] : [{ x: x(sample.position), y: y(sample[key]) }]));
  const visibleSelected =
    frame.samples.find((sample) => sample.time === selected?.time) ??
    (hovered === null ? frame.samples.at(-1) : undefined);
  const markerValue = visibleSelected?.[metric];
  const line = (key: Metric | 'tx') =>
    points(key)
      .map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(2)},${p.y.toFixed(2)}`)
      .join(' ');
  const path = line(metric);
  const plotPoints = points(metric);
  const area = plotPoints.length ? `${path} L${plotPoints.at(-1)!.x},${HEIGHT} L${plotPoints[0].x},${HEIGHT} Z` : '';
  const hoveredTime =
    hovered != null && selected
      ? new Date(selected.time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
      : null;
  return (
    <section
      className="relative flex min-h-44 min-w-0 flex-col overflow-hidden rounded-lg border border-neutral-200 bg-white shadow-xs dark:border-white/10 dark:bg-neutral-900/60 dark:shadow-none"
      aria-label={`${title} usage`}
    >
      <div className="relative z-10 px-4 pt-3.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-medium tracking-tight text-neutral-500 dark:text-neutral-400">{title}</h3>
          <span className="text-[10px] tabular-nums text-neutral-400 dark:text-neutral-500">{hoveredTime}</span>
        </div>
        <div className="mt-1 text-xl font-semibold tracking-tight tabular-nums text-neutral-900 dark:text-neutral-100 sm:text-2xl">
          {current != null ? format(current) : '—'}
        </div>
        <div className="mt-0.5 flex min-h-4 items-center gap-1.5 text-[11px] text-neutral-500 dark:text-neutral-400">
          {secondary ? (
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <span className="size-1.5 shrink-0 rounded-full bg-neutral-400" />↑{' '}
              {selected?.tx != null ? format(selected.tx) : '—'} sent
            </span>
          ) : capacityLabel ? (
            <span>{capacityLabel}</span>
          ) : (
            <span>No limit</span>
          )}
        </div>
      </div>
      <div className="relative mx-1 mt-3 min-h-20 flex-1">
        <svg
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          preserveAspectRatio="none"
          className="absolute inset-0 h-full w-full overflow-hidden"
          role="img"
          aria-label={`${title}: ${current != null ? format(current) : 'No live data'}. Last ${samples.length} readings.`}
          onPointerMove={(event) => {
            const bounds = event.currentTarget.getBoundingClientRect();
            const index = Math.round(
              ((((event.clientX - bounds.left) / bounds.width) * WIDTH - 4) / (WIDTH - 8)) * 59 - (60 - samples.length),
            );
            setHovered(Math.max(0, Math.min(samples.length - 1, index)));
          }}
          onPointerLeave={() => setHovered(null)}
        >
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--color-brand)" stopOpacity=".20" />
              <stop offset="100%" stopColor="var(--color-brand)" stopOpacity=".015" />
            </linearGradient>
          </defs>
          <path
            d={`M0,${HEIGHT - 4} H${WIDTH}`}
            className="stroke-neutral-200 dark:stroke-white/[.06]"
            fill="none"
            vectorEffect="non-scaling-stroke"
          />
          {area && <path d={area} fill={`url(#${gradientId})`} />}
          {secondary && (
            <path
              d={line('tx')}
              stroke="currentColor"
              className="text-neutral-400 dark:text-neutral-500"
              strokeWidth="1.25"
              fill="none"
              vectorEffect="non-scaling-stroke"
            />
          )}
          {path && (
            <path
              d={path}
              stroke="var(--color-brand)"
              strokeWidth="1.5"
              strokeLinejoin="round"
              strokeLinecap="round"
              fill="none"
              vectorEffect="non-scaling-stroke"
            />
          )}
          {current != null && selected && (
            <line
              x1={x(visibleSelected?.position ?? 59)}
              x2={x(visibleSelected?.position ?? 59)}
              y1={0}
              y2={HEIGHT}
              stroke="currentColor"
              className={hovered != null ? 'text-neutral-300 dark:text-neutral-700' : 'hidden'}
              strokeDasharray="2 3"
              vectorEffect="non-scaling-stroke"
            />
          )}
        </svg>
        {markerValue != null && visibleSelected && (
          <span
            data-chart-marker="true"
            aria-hidden="true"
            className="pointer-events-none absolute size-1.5 -translate-x-1/2 -translate-y-1/2 rounded-[2px] bg-brand"
            style={{
              left: `${(x(visibleSelected.position) / WIDTH) * 100}%`,
              top: `${(y(markerValue) / HEIGHT) * 100}%`,
            }}
          />
        )}
        {!plotPoints.length && (
          <span className="absolute inset-0 flex items-center justify-center text-[11px] text-neutral-500">
            <Badge>{secondary && samples.length ? 'Measuring traffic' : 'No live data'}</Badge>
          </span>
        )}
      </div>
    </section>
  );
}

export function ResourceCards({
  stats,
  resources,
  formatBytes,
  bytesToGiB,
  formatToTwo,
}: {
  stats: ServerStats | null;
  resources: ServerResources | null;
  formatBytes: (bytes: number) => string;
  bytesToGiB: (bytes: number) => number;
  formatToTwo: (n: number) => string;
}) {
  const [samples, setSamples] = useState<ResourceSample[]>([]);
  useEffect(() => {
    if (stats) setSamples((history) => addResourceSample(history, stats, Date.now()));
  }, [stats]);
  const frame = useAnimatedResourceHistory(samples);
  const gib = (value: number) => `${formatToTwo(bytesToGiB(value))} GiB`;
  const capacity = (value?: number) => (value ? value * 1024 * 1024 : undefined);
  return (
    <div className="grid w-full grid-cols-2 gap-3 lg:w-[40%]">
      <MetricCard
        title="Memory"
        samples={samples}
        frame={frame}
        metric="memory"
        format={gib}
        capacity={capacity(resources?.memory)}
        capacityLabel={resources?.memory ? `of ${formatToTwo(resources.memory / 1024)} GiB` : undefined}
      />
      <MetricCard
        title="CPU"
        samples={samples}
        frame={frame}
        metric="cpu"
        format={(value) => `${formatToTwo(value)}%`}
        capacity={resources?.cpu || undefined}
        capacityLabel={resources?.cpu ? `of ${resources.cpu}% CPU` : undefined}
      />
      <MetricCard
        title="Disk"
        samples={samples}
        frame={frame}
        metric="disk"
        format={gib}
        capacity={capacity(resources?.disk)}
        capacityLabel={resources?.disk ? `of ${formatToTwo(resources.disk / 1024)} GiB` : undefined}
      />
      <MetricCard
        title="Network"
        samples={samples}
        frame={frame}
        metric="rx"
        format={(value) => `${formatBytes(value)}/s`}
        secondary
      />
    </div>
  );
}
