import { useCallback, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApi } from '@/api/client';
import { useAuth } from '@/providers/AuthProvider';
import { Card } from '@/components/ui/Card';
import { Avatar } from '@/components/ui/Avatar';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/Tabs';
import { Header, LoadState, Metric, Trend, useAdminData, number, credits, gib, stamp } from './shared';
export function Overview() {
  const { token } = useAuth();
  const api = useApi(useCallback(() => token, [token]));
  const q = useAdminData('overview', () => api.admin.overview(), true);
  const chart = useAdminData('overview-week', () => api.admin.analytics(7), true);
  return (
    <div className="space-y-6">
      <Header
        title="Overview"
        description="A clear view of your users, servers, and economy."
        loading={q.loading}
        onRefresh={() => {
          void q.refresh();
          void chart.refresh();
        }}
      />
      <LoadState loading={!q.data && q.loading} error={q.error} retry={q.refresh} />
      {q.data && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Metric
              label="Users"
              value={number(q.data.users.total)}
              hint={`${number(q.data.users.suspended)} suspended · ${number(q.data.users.locked)} economy locks`}
            />
            <Metric label="Servers" value={number(q.data.servers.total)} hint={`${number(q.data.teams.total)} teams`} />
            <Metric
              label="Available credits"
              value={credits(q.data.wallet.creditsCents)}
              hint="Across main team wallets"
            />
            <Metric
              label="Paid purchases (USD)"
              value={`$${(Number(q.data.revenue.usdCents) / 100).toLocaleString(undefined, { minimumFractionDigits: 2 })}`}
              hint="Confirmed payments, all time"
            />
          </div>
          {chart.data ? (
            <div className="grid gap-4 lg:grid-cols-2">
              <Trend title="New users" points={chart.data.points.map((p) => ({ day: p.day, value: p.users }))} />
              <Trend
                title="Servers created"
                points={chart.data.points.map((p) => ({ day: p.day, value: p.servers }))}
              />
            </div>
          ) : (
            <LoadState loading={chart.loading} error={chart.error} retry={chart.refresh} />
          )}
          <div className="grid gap-4 lg:grid-cols-3">
            <Card className="p-5 lg:col-span-2">
              <div className="flex items-center justify-between">
                <h2 className="font-semibold">Recent registrations</h2>
                <Link to="/admin/users" className="text-sm text-brand">
                  View users
                </Link>
              </div>
              <div className="mt-4 divide-y divide-neutral-200 dark:divide-white/5">
                {q.data.recent.map((u) => (
                  <Link key={u.id} to={`/admin/users?user=${u.id}`} className="flex items-center gap-3 py-3">
                    <Avatar size={28} username={u.username} email={u.email} className="rounded-md" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{u.username || u.email}</p>
                      <p className="truncate text-xs text-neutral-500">{u.email}</p>
                    </div>
                    <span className="text-xs text-neutral-500">{stamp(u.createdAt)}</span>
                  </Link>
                ))}
              </div>
            </Card>
            <Card className="p-5">
              <h2 className="font-semibold">Allocated resources</h2>
              <p className="mt-1 text-xs text-neutral-500">Server limits, not current consumption.</p>
              <dl className="mt-6 space-y-5">
                {[
                  ['Memory', gib(q.data.servers.memoryMb)],
                  ['Disk', gib(q.data.servers.diskMb)],
                  ['CPU', `${number(q.data.servers.cpuPercent)}%`],
                ].map(([l, v]) => (
                  <div key={l} className="flex justify-between text-sm">
                    <dt className="text-neutral-500">{l}</dt>
                    <dd className="font-mono">{v}</dd>
                  </div>
                ))}
              </dl>
              <Link to="/admin/infrastructure" className="mt-6 inline-block text-sm text-brand">
                View infrastructure
              </Link>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
export function Analytics() {
  const { token } = useAuth();
  const api = useApi(useCallback(() => token, [token]));
  const [days, setDays] = useState(30);
  const q = useAdminData(`analytics-${days}`, () => api.admin.analytics(days));
  return (
    <div className="space-y-6">
      <Header
        title="Analytics"
        description="Understand growth, credit activity, and paid purchases."
        loading={q.loading}
        onRefresh={q.refresh}
      >
        <Tabs defaultValue="30" value={String(days)} onValueChange={(v) => setDays(Number(v))}>
          <TabsList>
            {[7, 30, 90].map((d) => (
              <TabsTrigger key={d} value={String(d)}>
                {d} days
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </Header>
      <LoadState loading={!q.data && q.loading} error={q.error} retry={q.refresh} />
      {q.data && (
        <>
          <div className="grid gap-4 lg:grid-cols-2">
            {(
              [
                ['New users', 'users', number],
                ['Servers created', 'servers', number],
                ['Credits issued', 'earnedCents', credits],
                ['Credits spent', 'spentCents', credits],
                ['Paid purchases (USD)', 'revenueCents', (v: number) => `$${(v / 100).toFixed(2)}`],
              ] as const
            ).map(([title, key, format]) => (
              <Trend
                key={key}
                title={title}
                format={format}
                points={q.data!.points.map((p) => ({ day: p.day, value: p[key] }))}
              />
            ))}
          </div>
          <p className="max-w-3xl text-xs leading-relaxed text-neutral-500">
            Registrations and server creations reflect records currently retained in the app. Credit transfers and
            pocket movements are excluded from economy totals.
          </p>
        </>
      )}
    </div>
  );
}
