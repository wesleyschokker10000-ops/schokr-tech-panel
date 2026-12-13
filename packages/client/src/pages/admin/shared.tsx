import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { ArrowPathIcon } from '@heroicons/react/24/outline';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { PageSkeleton } from '@/components/ui/Skeleton';
import { ServerPageCrumb } from '@/pages/server/ServerPageCrumb';
export const number = (n: unknown) => Number(n || 0).toLocaleString();
export const credits = (n: unknown) => (Number(n || 0) / 100).toLocaleString(undefined, { maximumFractionDigits: 2 });
export const gib = (n: unknown) =>
  `${(Number(n || 0) / 1024).toLocaleString(undefined, { maximumFractionDigits: 1 })} GiB`;
export const stamp = (s: string) => new Date(s.includes('T') ? s : s.replace(' ', 'T') + 'Z').toLocaleString();
export function useAdminData<T>(key: string, load: () => Promise<T>, poll = false) {
  const ref = useRef(load);
  ref.current = load;
  const sequence = useRef(0);
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const refresh = useCallback(async () => {
    const n = ++sequence.current;
    setLoading(true);
    setError('');
    try {
      const r = await ref.current();
      if (n === sequence.current) setData(r);
    } catch (e) {
      if (n === sequence.current) setError(e instanceof Error ? e.message : 'Unable to load this page.');
    } finally {
      if (n === sequence.current) setLoading(false);
    }
  }, []);
  useEffect(() => {
    setData(null);
    void refresh();
    const timer = poll
      ? window.setInterval(() => {
          if (!document.hidden) void refresh();
        }, 30000)
      : null;
    const invalidate = () => {
      sequence.current++;
    };
    return () => {
      invalidate();
      if (timer) window.clearInterval(timer);
    };
  }, [refresh, poll, key]);
  return { data, loading, error, refresh };
}
export function Header({
  title,
  description,
  loading,
  onRefresh,
  children,
}: {
  title: string;
  description: string;
  loading: boolean;
  onRefresh: () => void;
  children?: ReactNode;
}) {
  return (
    <>
      <ServerPageCrumb
        group="Admin"
        section={title}
        actions={
          <Button variant="ghost" size="md" aria-label="Refresh" disabled={loading} onClick={onRefresh}>
            <ArrowPathIcon className={`size-4 ${loading ? 'animate-spin' : ''}`} />
          </Button>
        }
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-semibold text-neutral-900 dark:text-neutral-100">{title}</h1>
          <p className="text-sm text-neutral-600 dark:text-neutral-400">{description}</p>
        </div>
        {children}
      </div>
    </>
  );
}
export function LoadState({ loading, error, retry }: { loading: boolean; error: string; retry: () => void }) {
  if (error)
    return (
      <div role="alert" className="rounded-lg border border-red-500/20 bg-red-500/5 p-5 text-sm">
        <p>{error}</p>
        <Button variant="secondary" className="mt-3" onClick={retry}>
          Try again
        </Button>
      </div>
    );
  return loading ? <PageSkeleton layout="cards" /> : null;
}
export function Search({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
}) {
  return (
    <Input
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      aria-label={placeholder}
      className="w-full sm:max-w-sm"
    />
  );
}
export function Pager({
  page,
  total,
  loading,
  onChange,
}: {
  page: number;
  total: number;
  loading: boolean;
  onChange: (p: number) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 px-4 py-3 text-xs text-neutral-500">
      <span>
        {number(total)} results · Page {page} of {Math.max(1, Math.ceil(total / 25))}
      </span>
      <div className="flex gap-1">
        <Button variant="ghost" size="sm" disabled={loading || page <= 1} onClick={() => onChange(page - 1)}>
          Previous
        </Button>
        <Button variant="ghost" size="sm" disabled={loading || page * 25 >= total} onClick={() => onChange(page + 1)}>
          Next
        </Button>
      </div>
    </div>
  );
}
export function Metric({ label, value, hint }: { label: string; value: ReactNode; hint?: ReactNode }) {
  return (
    <Card className="p-5">
      <p className="text-sm text-neutral-500 dark:text-neutral-400">{label}</p>
      <p className="mt-2 font-mono text-2xl tracking-tight">{value}</p>
      {hint && <p className="mt-2 text-xs text-neutral-500">{hint}</p>}
    </Card>
  );
}
export function Trend({
  title,
  points,
  format = number,
}: {
  title: string;
  points: { day: string; value: number }[];
  format?: (value: number) => string;
}) {
  const id = useId();
  const [at, setAt] = useState<number | null>(null);
  const safeAt = at != null && at < points.length ? at : null;
  const peak = Math.max(1, ...points.map((p) => p.value));
  const x = (i: number) => (points.length <= 1 ? 300 : (i * 600) / (points.length - 1));
  const y = (v: number) => 132 - (v / peak) * 112;
  const path = points.map((p, i) => `${i ? 'L' : 'M'}${x(i)},${y(p.value)}`).join(' ');
  const selected = safeAt == null ? null : points[safeAt];
  const total = points.reduce((n, p) => n + p.value, 0);
  return (
    <Card className="overflow-hidden p-5">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="text-sm text-neutral-500 dark:text-neutral-400">{title}</h2>
          <p aria-live="polite" className="mt-1 font-mono text-2xl tracking-tight">
            {format(selected?.value ?? total)}
          </p>
        </div>
        <span className="mt-1 text-xs text-neutral-500">
          {selected ? new Date(selected.day + 'T00:00:00Z').toLocaleDateString() : 'Period total'}
        </span>
      </div>
      <div
        className="relative mt-5 h-36 touch-pan-y"
        onPointerMove={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          setAt(
            Math.max(
              0,
              Math.min(points.length - 1, Math.round(((e.clientX - box.left) / box.width) * (points.length - 1))),
            ),
          );
        }}
        onPointerLeave={() => setAt(null)}
      >
        <svg
          role="img"
          aria-label={title}
          viewBox="0 0 600 144"
          preserveAspectRatio="none"
          className="h-full w-full overflow-visible text-brand"
        >
          <defs>
            <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="currentColor" stopOpacity=".2" />
              <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
            </linearGradient>
          </defs>
          {[20, 76, 132].map((v) => (
            <line
              key={v}
              x1="0"
              x2="600"
              y1={v}
              y2={v}
              className="stroke-neutral-200 dark:stroke-white/5"
              vectorEffect="non-scaling-stroke"
            />
          ))}
          {points.length > 0 && (
            <>
              <path d={`${path} L600,144 L0,144 Z`} fill={`url(#${id})`} />
              <path d={path} fill="none" stroke="currentColor" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
            </>
          )}
        </svg>
        {selected && safeAt != null && (
          <div
            className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 size-2 rounded-xs bg-brand ring-2 ring-white dark:ring-neutral-900"
            style={{ left: `${x(safeAt) / 6}%`, top: `${(y(selected.value) / 144) * 100}%` }}
          />
        )}
      </div>
      <input
        className="sr-only"
        type="range"
        min="0"
        max={Math.max(0, points.length - 1)}
        value={safeAt ?? 0}
        aria-label={`${title}: inspect a day`}
        onFocus={() => setAt(0)}
        onChange={(e) => setAt(Number(e.target.value))}
        onBlur={() => setAt(null)}
      />
      <div className="mt-2 flex justify-between text-xs text-neutral-500">
        <span>{points[0]?.day}</span>
        <span>{points.at(-1)?.day}</span>
      </div>
    </Card>
  );
}
export const tableClass =
  'w-full text-left text-sm [&_th]:px-4 [&_th]:py-3 [&_th]:font-medium [&_th]:text-neutral-500 [&_td]:px-4 [&_td]:py-3 [&_tbody_tr]:border-t [&_tbody_tr]:border-neutral-200 dark:[&_tbody_tr]:border-white/5';
