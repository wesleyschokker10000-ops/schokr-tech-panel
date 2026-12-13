import { useCallback, useState } from 'react';
import { useApi } from '@/api/client';
import { useAuth } from '@/providers/AuthProvider';
import { ServerPageCrumb } from '@/pages/server/ServerPageCrumb';
import { ActivityLog } from '@/components/ui/ActivityLog';
import { LoadState, useAdminData } from './shared';
export function Activity() {
  const { token } = useAuth();
  const api = useApi(useCallback(() => token, [token]));
  const [page, setPage] = useState(1);
  const q = useAdminData(`activity-${page}`, () => api.admin.activity(page));
  return (
    <div className="space-y-6">
      <ServerPageCrumb group="Admin" section="Activity" />
      <LoadState loading={false} error={q.error} retry={q.refresh} />
      <ActivityLog
        title="Activity"
        description="Account activity and recorded staff changes across the app."
        items={(q.data?.items ?? []).map((a) => ({
          ...a,
          action: String(a.metadata?.operation || a.action),
          description: typeof a.metadata?.reason === 'string' ? a.metadata.reason : null,
        }))}
        loading={q.loading}
        page={page}
        totalPages={Math.ceil((q.data?.total ?? 0) / 25)}
        total={q.data?.total ?? 0}
        onPage={setPage}
        onRefresh={q.refresh}
      />
    </div>
  );
}
