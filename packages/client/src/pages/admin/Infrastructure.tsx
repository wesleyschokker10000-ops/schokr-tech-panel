import { Switch } from '@/components/ui/Switch';
import { useCallback, useState } from 'react';
import { useAuth } from '@/providers/AuthProvider';
import { useApi } from '@/api/client';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/EmptyState';
import { Header, LoadState, useAdminData, gib, number } from './shared';
function Gauge({
  label,
  used,
  total,
  unit,
}: {
  label: string;
  used: number;
  total: number;
  unit: 'percent' | 'memory';
}) {
  const percent = total > 0 ? Math.max(0, Math.min(100, (used / total) * 100)) : 0;
  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-2 text-xs">
        <span className="text-neutral-500">{label}</span>
        <span className="font-mono">{unit === 'percent' ? `${used.toFixed(1)}%` : `${gib(used)} / ${gib(total)}`}</span>
      </div>
      <div className="h-1 rounded-full bg-neutral-200 dark:bg-white/10">
        <div
          className="h-full rounded-full bg-brand transition-[width] duration-500 motion-reduce:transition-none"
          style={{ width: `${percent}%` }}
        />
      </div>
    </div>
  );
}
export function Infrastructure() {
  const { token } = useAuth();
  const api = useApi(useCallback(() => token, [token]));
  const locations = useAdminData('location-access', () => api.admin.locationAccess());
  const [locationError, setLocationError] = useState('');
  const [savingLocation, setSavingLocation] = useState<number | null>(null);
  async function setPlus(id: number, plusOnly: boolean) {
    setSavingLocation(id);
    setLocationError('');
    try {
      await api.admin.setLocationAccess(id, plusOnly);
      await locations.refresh();
    } catch (cause) {
      setLocationError((cause as Error).message);
    } finally {
      setSavingLocation(null);
    }
  }
  const q = useAdminData('infrastructure', () => api.admin.nodes(), true);
  return (
    <div className="space-y-6">
      <Header
        title="Infrastructure"
        description="Current node health and physical resource usage. Updates every 30 seconds."
        loading={q.loading}
        onRefresh={q.refresh}
      />
      <LoadState loading={!q.data && q.loading} error={q.error} retry={q.refresh} />
      <Card className="p-5">
        <h2 className="font-semibold">Location access</h2>
        <p className="mt-1 text-sm text-neutral-500">
          Require Plus for new servers and incoming transfers. Existing non-Plus servers in a newly locked location get
          seven days to move or be deleted, then they are suspended.
        </p>
        {locationError && (
          <p role="alert" className="mt-3 text-sm text-red-600">
            {locationError}
          </p>
        )}
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {locations.data?.items.map((location) => (
            <div
              key={location.id}
              className="flex items-center justify-between gap-3 rounded-md border border-neutral-200 p-3 text-sm dark:border-neutral-800"
            >
              <span>
                {location.name}
                <span className="mt-1 block text-xs text-neutral-500">
                  {location.plusOnly ? 'Plus only' : 'All teams'}
                </span>
              </span>
              <Switch
                checked={location.plusOnly}
                disabled={savingLocation !== null}
                onChange={(next) => void setPlus(location.id, next)}
                label={`Plus only: ${location.name}`}
              />
            </div>
          ))}
        </div>
      </Card>
      {q.data &&
        (q.data.items.length ? (
          <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
            {q.data.items.map((n) => {
              const cpu = n.stats?.cpu as { used?: number; threads?: number; model?: string } | undefined;
              const memory = n.stats?.memory as { used?: number; total?: number } | undefined;
              const disk = n.stats?.disk as { used?: number; total?: number } | undefined;
              const daemon = n.stats?.daemon as { servers_running?: number; servers_total?: number } | undefined;
              return (
                <Card key={n.id} className="p-5">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="font-semibold">{n.name}</h2>
                    <Badge tone={n.maintenanceMode ? 'warning' : n.available ? 'success' : 'danger'}>
                      {n.maintenanceMode ? 'Maintenance' : n.available ? 'Reachable' : 'Unreachable'}
                    </Badge>
                  </div>
                  <p className="mt-1 truncate text-xs text-neutral-500">{n.fqdn}</p>
                  {n.available ? (
                    <div className="mt-6 space-y-5">
                      <Gauge label="CPU" used={Number(cpu?.used || 0)} total={100} unit="percent" />
                      <Gauge
                        label="Memory"
                        used={Number(memory?.used || 0)}
                        total={Number(memory?.total || n.memory)}
                        unit="memory"
                      />
                      <Gauge
                        label="Disk"
                        used={Number(disk?.used || 0)}
                        total={Number(disk?.total || n.disk)}
                        unit="memory"
                      />
                      <div className="flex justify-between border-t border-neutral-200 pt-4 text-xs text-neutral-500 dark:border-white/10">
                        <span>{number(cpu?.threads)} CPU threads</span>
                        <span>
                          {number(daemon?.servers_running)} / {number(daemon?.servers_total)} running
                        </span>
                      </div>
                    </div>
                  ) : (
                    <p className="mt-8 text-sm text-neutral-500">No live readings are available from this node.</p>
                  )}
                </Card>
              );
            })}
          </div>
        ) : (
          <EmptyState title="No nodes available" description="Add a node in the panel to see it here." />
        ))}
    </div>
  );
}
