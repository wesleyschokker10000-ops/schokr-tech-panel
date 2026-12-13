import { useBonusRitual } from '@/components/halloween/useBonusRitual';
import { HiddenPumpkin } from '@/components/halloween/HiddenPumpkin';
import { useLocale } from '@/hooks/useLocale';
import { PageSkeleton } from '@/components/ui/Skeleton';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { ArrowDownTrayIcon, ArrowPathIcon } from '@heroicons/react/24/outline';
import { useAuth } from '@/providers/AuthProvider';
import { useTenants } from '@/providers/TenantProvider';
import { useApi } from '@/api/client';
import type { AnalyticsResponse, StatePeriod } from '@/api/types';
import { ServerPageCrumb } from './ServerPageCrumb';
import { AnalyticsChart } from './AnalyticsChart';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { RANGE_OPTIONS, csvForPoints, duration, formatBytes, localInputDate, stateLabel } from './analyticsHelpers';

export function AnalyticsPage() {
  const ritual = useBonusRitual('bonus-chronicle');
  const locale = useLocale();
  const { serverId = '' } = useParams();
  const { selectedTenantId } = useTenants();
  const { token } = useAuth();
  const getToken = useCallback(() => token, [token]);
  const api = useApi(getToken);
  const [preset, setPreset] = useState('24');
  const [range, setRange] = useState(() => ({ from: Date.now() - 24 * 3600_000, to: Date.now() }));
  const [draftFrom, setDraftFrom] = useState(localInputDate(range.from));
  const [draftTo, setDraftTo] = useState(localInputDate(range.to));
  const [data, setData] = useState<AnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [metric, setMetric] = useState('all');
  const [statistic, setStatistic] = useState<'average' | 'peak'>('average');
  const [showOffline, setShowOffline] = useState(true);
  const [periodFilter, setPeriodFilter] = useState('interruptions');
  const [page, setPage] = useState(1);
  const request = useRef(0);
  const refresh = useCallback(() => {
    if (preset === 'custom') {
      setRange((old) => ({ ...old }));
      return;
    }
    const to = Date.now();
    setRange({ from: to - Number(preset) * 3600_000, to });
  }, [preset]);
  const invalidate = useCallback(() => {
    request.current++;
  }, []);
  useEffect(() => {
    if (!selectedTenantId || !serverId) return;
    const run = ++request.current;
    setLoading(true);
    setError('');
    void api.servers
      .analytics(selectedTenantId, serverId, range.from, range.to)
      .then((result) => {
        if (run === request.current) {
          setData(result);
          setPage(1);
        }
      })
      .catch((failure: unknown) => {
        if (run === request.current) {
          setError(failure instanceof Error ? failure.message : 'Unable to load analytics');
          setData(null);
        }
      })
      .finally(() => {
        if (run === request.current) setLoading(false);
      });
    return () => invalidate();
  }, [api, selectedTenantId, serverId, range, invalidate]);
  useEffect(() => {
    if (preset === 'custom') return;
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') refresh();
    }, 60_000);
    return () => clearInterval(timer);
  }, [refresh, preset]);
  const choosePreset = (value: string) => {
    ritual(`range:${value}`);
    setPreset(value);
    if (value === 'custom') {
      setDraftFrom(localInputDate(range.from));
      setDraftTo(localInputDate(range.to));
      return;
    }
    const to = Date.now();
    setRange({ from: to - Number(value) * 3600_000, to });
  };
  const applyCustom = () => {
    const from = new Date(draftFrom).getTime(),
      to = new Date(draftTo).getTime();
    if (
      !Number.isFinite(from) ||
      !Number.isFinite(to) ||
      from >= to ||
      to > Date.now() ||
      from < Date.now() - 180 * 86400_000
    ) {
      setError('Choose a valid range within the last 180 days.');
      return;
    }
    setRange({ from, to });
  };
  const exportCsv = () => {
    if (!data) return;
    const url = URL.createObjectURL(new Blob([csvForPoints(data.points)], { type: 'text/csv;charset=utf-8' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `server-analytics-${new Date(data.from).toISOString().slice(0, 10)}.csv`;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  };
  const zoom = (period: StatePeriod) => {
    const margin = Math.max(15 * 60_000, ((period.toAt ?? Date.now()) - period.fromAt) * 0.2);
    const from = Math.max(Date.now() - 180 * 86400_000, period.fromAt - margin),
      to = Math.min(Date.now(), (period.toAt ?? Date.now()) + margin);
    setPreset('custom');
    setDraftFrom(localInputDate(from));
    setDraftTo(localInputDate(to));
    setRange({ from, to });
  };
  const periods =
    data?.periods.filter(
      (period) =>
        periodFilter === 'all' ||
        (periodFilter === 'offline' ? period.state === 'offline' : period.state !== 'running'),
    ) ?? [];
  const pageCount = Math.max(1, Math.ceil(periods.length / 10));
  const stamp = (at: number) =>
    new Date(at).toLocaleString(locale, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  const totalNetwork = data?.points.reduce((sum, point) => sum + point.rxBytes + point.txBytes, 0) ?? 0;
  const memoryPeak = data?.points.some((point) => point.memoryMax != null)
    ? Math.max(...data.points.map((point) => point.memoryMax ?? 0))
    : null;
  const cards = data
    ? [
        {
          label: 'Observed uptime',
          value: data.summary.uptimePercent == null ? '—' : `${data.summary.uptimePercent.toFixed(2)}%`,
          detail: `${duration(data.summary.onlineMs)} running · ${data.summary.coveragePercent.toFixed(1)}% coverage`,
        },
        {
          label: 'Time offline',
          value: duration(data.summary.offlineMs),
          detail: `${data.periods.filter((period) => period.state === 'offline').length} offline periods in range`,
        },
        {
          label: 'Data transferred',
          value: data.points.some((point) => point.networkSeconds > 0) ? formatBytes(totalNetwork) : '—',
          detail: 'Received + sent during measured intervals',
        },
        {
          label: 'Peak memory',
          value: formatBytes(memoryPeak),
          detail: `of ${formatBytes(data.limits.memoryMb * 1024 ** 2)} allocated`,
        },
      ]
    : [];
  return (
    <div className="space-y-6">
      <ServerPageCrumb
        group="server"
        section="Analytics"
        actions={
          <div className="flex gap-2">
            <Button
              variant="secondary"
              onClick={refresh}
              disabled={loading}
              leftIcon={<ArrowPathIcon className="size-4" />}
            >
              Refresh
            </Button>
            <Button
              variant="secondary"
              onClick={exportCsv}
              disabled={!data || !data.points.some((point) => point.samples)}
              leftIcon={<ArrowDownTrayIcon className="size-4" />}
            >
              Export CSV
            </Button>
          </div>
        }
      />
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Analytics</h1>
        <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
          Resource usage, traffic, and the time your server spends online or offline.
        </p>
      </div>
      <div className="space-y-3 rounded-lg border border-neutral-200 bg-white p-4 shadow-xs dark:border-white/10 dark:bg-neutral-900/60 dark:shadow-none">
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-40 flex-1">
            <label
              htmlFor="analytics-range"
              className="mb-1.5 block text-xs font-medium text-neutral-500 dark:text-neutral-400"
            >
              Time range
            </label>
            <Select id="analytics-range" value={preset} onChange={choosePreset} options={RANGE_OPTIONS} />
          </div>
          <div className="min-w-36 flex-1">
            <label
              htmlFor="analytics-metric"
              className="mb-1.5 block text-xs font-medium text-neutral-500 dark:text-neutral-400"
            >
              Charts
            </label>
            <Select
              id="analytics-metric"
              value={metric}
              onChange={(value) => {
                setMetric(value);
                ritual(`metric:${value}`);
              }}
              options={[
                { value: 'all', label: 'All metrics' },
                { value: 'resources', label: 'CPU, memory & disk' },
                { value: 'cpu', label: 'CPU only' },
                { value: 'memory', label: 'Memory only' },
                { value: 'disk', label: 'Disk only' },
                { value: 'network', label: 'Network traffic' },
              ]}
            />
          </div>
          <div className="min-w-32 flex-1">
            <label
              htmlFor="analytics-statistic"
              className="mb-1.5 block text-xs font-medium text-neutral-500 dark:text-neutral-400"
            >
              Chart values
            </label>
            <Select
              id="analytics-statistic"
              value={statistic}
              onChange={(value) => {
                setStatistic(value as 'average' | 'peak');
                ritual(`statistic:${value}`);
              }}
              options={[
                { value: 'average', label: 'Averages' },
                { value: 'peak', label: 'Peaks' },
              ]}
            />
          </div>
          <Button
            variant={showOffline ? 'secondary' : 'ghost'}
            onClick={() => {
              setShowOffline(!showOffline);
              ritual(`offline:${!showOffline}`);
            }}
            aria-pressed={showOffline}
          >
            Shade offline periods
          </Button>
        </div>
        {preset === 'custom' && (
          <div className="flex flex-wrap items-end gap-3">
            <div className="min-w-48 flex-1">
              <label htmlFor="analytics-from" className="mb-1 block text-xs text-neutral-500">
                From
              </label>
              <Input
                id="analytics-from"
                type="datetime-local"
                value={draftFrom}
                onChange={(event) => setDraftFrom(event.target.value)}
              />
            </div>
            <div className="min-w-48 flex-1">
              <label htmlFor="analytics-to" className="mb-1 block text-xs text-neutral-500">
                To
              </label>
              <Input
                id="analytics-to"
                type="datetime-local"
                value={draftTo}
                onChange={(event) => setDraftTo(event.target.value)}
              />
            </div>
            <Button onClick={applyCustom}>Apply range</Button>
          </div>
        )}
      </div>
      {error && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/20 dark:text-red-300"
        >
          {error}
        </div>
      )}
      {loading && !data && <PageSkeleton layout="charts" />}
      {data && (
        <div className="space-y-6" aria-busy={loading}>
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            {cards.map((card) => (
              <section
                key={card.label}
                className="rounded-lg border border-neutral-200 bg-white p-4 shadow-xs dark:border-white/10 dark:bg-neutral-900/60 dark:shadow-none"
              >
                <h2 className="text-xs font-medium text-neutral-500 dark:text-neutral-400">{card.label}</h2>
                <p className="mt-2 text-2xl font-semibold tracking-tight tabular-nums">{card.value}</p>
                <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">{card.detail}</p>
              </section>
            ))}
          </div>
          {data.firstCollectedAt == null && (
            <div className="rounded-lg border border-neutral-200 p-4 text-sm text-neutral-500 dark:border-white/10 dark:text-neutral-400">
              History is starting for this server. The first reading should arrive within a minute. Analytics continue
              collecting when the console is closed.
            </div>
          )}
          <section className="rounded-lg border border-neutral-200 bg-white p-4 shadow-xs dark:border-white/10 dark:bg-neutral-900/60 dark:shadow-none">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-sm font-semibold">Server availability</h2>
              <div className="flex flex-wrap items-center gap-4 text-xs text-neutral-500">
                <span className="flex items-center gap-1.5">
                  <span className="size-2 rounded-sm bg-brand" />
                  Running
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="size-2 rounded-sm bg-neutral-400" />
                  Offline
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="size-2 rounded-sm border border-dashed border-neutral-500" />
                  No data
                </span>
                <span>Other: starting, installing, suspended</span>
              </div>
            </div>
            <div
              className="relative mt-4 h-6 overflow-hidden rounded-md bg-neutral-100 dark:bg-neutral-800"
              role="img"
              aria-label="Availability timeline. Use the periods table below to inspect or zoom into a period."
            >
              {data.periods.map((period) => (
                <button
                  key={period.id}
                  type="button"
                  onClick={() => zoom(period)}
                  title={`${stateLabel(period.state)} · ${stamp(period.fromAt)} – ${stamp(period.toAt ?? data.to)} · ${duration((period.toAt ?? data.to) - period.fromAt)}`}
                  aria-label={`${stateLabel(period.state)} from ${stamp(period.fromAt)}; zoom into period`}
                  className={`absolute inset-y-0 cursor-pointer border-r border-white/20 hover:opacity-80 ${period.state === 'running' ? 'bg-brand/80' : period.state === 'offline' ? 'bg-neutral-400 dark:bg-neutral-600' : period.state === 'unknown' ? 'bg-[repeating-linear-gradient(135deg,transparent,transparent_4px,rgba(128,128,128,.15)_4px,rgba(128,128,128,.15)_5px)]' : 'bg-neutral-300 dark:bg-neutral-500'}`}
                  style={{
                    left: `${((period.fromAt - data.from) / (data.to - data.from)) * 100}%`,
                    width: `${(((period.toAt ?? data.to) - period.fromAt) / (data.to - data.from)) * 100}%`,
                  }}
                />
              ))}
            </div>
            <div className="mt-2 flex justify-between text-[10px] text-neutral-400">
              <span>{stamp(data.from)}</span>
              <span>{stamp(data.to)}</span>
            </div>
            <p className="mt-3 text-xs text-neutral-500 dark:text-neutral-400">
              Missing readings are shown as no data, not offline time. Uptime includes only observed periods. Click a
              period to zoom in.
            </p>
          </section>
          <div className="grid gap-4 xl:grid-cols-2">
            {(
              [
                { metric: 'cpu', title: 'CPU' },
                { metric: 'memory', title: 'Memory' },
                { metric: 'disk', title: 'Disk' },
                { metric: 'network', title: 'Network' },
              ] as const
            )
              .filter(
                (chart) =>
                  metric === 'all' || metric === chart.metric || (metric === 'resources' && chart.metric !== 'network'),
              )
              .map((chart) => (
                <AnalyticsChart
                  key={chart.metric}
                  title={chart.title}
                  data={data}
                  metric={chart.metric}
                  statistic={statistic}
                  showOffline={showOffline}
                />
              ))}
          </div>
          <section className="overflow-hidden rounded-lg border border-neutral-200 bg-white shadow-xs dark:border-white/10 dark:bg-neutral-900/60 dark:shadow-none">
            <div className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div>
                <h2 className="text-sm font-semibold">Availability periods</h2>
                <p className="mt-1 text-xs text-neutral-500">Inspect downtime or zoom into a state change.</p>
              </div>
              <div className="w-52">
                <Select
                  value={periodFilter}
                  onChange={(value) => {
                    setPeriodFilter(value);
                    setPage(1);
                  }}
                  options={[
                    { value: 'interruptions', label: 'Offline & other states' },
                    { value: 'offline', label: 'Offline only' },
                    { value: 'all', label: 'All states' },
                  ]}
                />
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-y border-neutral-200 bg-neutral-50 text-xs text-neutral-500 dark:border-white/10 dark:bg-white/[.02]">
                  <tr>
                    {['State', 'From', 'Until', 'Duration', ''].map((title) => (
                      <th key={title} className="px-4 py-2.5 font-medium">
                        {title}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100 dark:divide-white/5">
                  {periods.slice((Math.min(page, pageCount) - 1) * 10, Math.min(page, pageCount) * 10).map((period) => (
                    <tr key={period.id}>
                      <td className="whitespace-nowrap px-4 py-3">{stateLabel(period.state)}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-neutral-500">{stamp(period.fromAt)}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-neutral-500">{stamp(period.toAt ?? data.to)}</td>
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-xs">
                        {duration((period.toAt ?? data.to) - period.fromAt)}
                      </td>
                      <td className="px-4 py-3">
                        <Button size="sm" variant="ghost" onClick={() => zoom(period)}>
                          Zoom
                        </Button>
                      </td>
                    </tr>
                  ))}
                  {!periods.length && (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-neutral-500">
                        No matching periods in this range.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            {pageCount > 1 && (
              <div className="flex items-center justify-between gap-3 border-t border-neutral-200 p-3 text-xs text-neutral-500 dark:border-white/10">
                <span>
                  Page {Math.min(page, pageCount)} of {pageCount}
                </span>
                <div className="flex gap-2">
                  <Button size="sm" variant="ghost" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                    Previous
                  </Button>
                  <Button size="sm" variant="ghost" disabled={page >= pageCount} onClick={() => setPage(page + 1)}>
                    Next
                  </Button>
                </div>
              </div>
            )}
          </section>
          <p className="text-xs leading-relaxed text-neutral-500 dark:text-neutral-400">
            Collected every minute. Minute detail is kept for 48 hours, 15-minute summaries for 30 days, and hourly
            summaries for 180 days. Charts combine readings to fit the selected range. All times are local.{' '}
            {data.firstCollectedAt ? `History available from ${stamp(data.firstCollectedAt)}.` : ''}{' '}
            {data.lastCollectedAt ? `Last sampled ${stamp(data.lastCollectedAt)}.` : ''}
          </p>
        </div>
      )}
      <HiddenPumpkin id="bonus-chronicle" className="ml-auto mt-2 flex" />
      <HiddenPumpkin id="spell" className="ml-auto mt-2 flex" />
    </div>
  );
}
