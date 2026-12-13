import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { ActivityLog } from '@/components/ui/ActivityLog';
import { useTenants } from '@/providers/TenantProvider';
import { useAuth } from '@/providers/AuthProvider';
import { useApi } from '@/api/client';
import { ServerPageCrumb } from './ServerPageCrumb';
import { useSSE } from '@/hooks/useSSE';

interface ActivityEntry {
  actorUsername?: string | null;
  actorEmail?: string | null;
  uuid: string;
  action: string;
  description: string;
  ip: string | null;
  occurredAt: string;
  context?: Record<string, unknown> | null;
}

export function ActivityPage() {
  const { serverId } = useParams<{ serverId: string }>();
  const { selectedTenantId } = useTenants();
  const { token } = useAuth();
  const getToken = useCallback(() => token, [token]);
  const api = useApi(getToken);
  const [entries, setEntries] = useState<ActivityEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const request = useRef(0);
  const pageSize = 20;
  const loadActivity = useCallback(async () => {
    if (!selectedTenantId || !serverId) return;
    const current = ++request.current;
    setLoading(true);
    try {
      const response = await api.servers.activity(selectedTenantId, serverId);
      if (current !== request.current) return;
      setEntries(response.items ?? []);
      setError(null);
    } catch (failure) {
      if (current === request.current) setError((failure as Error).message || 'Unable to load activity');
    } finally {
      if (current === request.current) setLoading(false);
    }
  }, [api, selectedTenantId, serverId]);
  const invalidate = useCallback(() => {
    request.current++;
  }, []);
  useEffect(() => {
    setError(null);
    setEntries([]);
    setPage(1);
    void loadActivity();
    return invalidate;
  }, [loadActivity, invalidate]);
  useSSE({
    tenantIds: selectedTenantId ? [selectedTenantId] : [],
    onUpdate: (update) => {
      if (update.tenantId === selectedTenantId && update.type === 'server_updated' && update.data.id === serverId)
        void loadActivity();
    },
  });
  const totalPages = Math.max(1, Math.ceil(entries.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  return (
    <div className="space-y-6">
      <ServerPageCrumb group="server" section="Activity" />
      {error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
      <ActivityLog
        title="Server activity"
        description="Recent actions for this server."
        loading={loading}
        page={currentPage}
        totalPages={totalPages}
        total={entries.length}
        onPage={setPage}
        onRefresh={() => void loadActivity()}
        items={entries.slice((currentPage - 1) * pageSize, currentPage * pageSize).map((entry) => ({
          id: entry.uuid,
          action: entry.action,
          createdAt: entry.occurredAt,
          actor: entry.actorUsername || entry.actorEmail || 'System',
          actorEmail: entry.actorEmail,
          description: entry.description,
          metadata: entry.ip ? { ...entry.context, ip: entry.ip } : entry.context,
        }))}
      />
    </div>
  );
}

export default ActivityPage;
