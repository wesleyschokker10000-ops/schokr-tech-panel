import { HiddenPumpkin } from '@/components/halloween/HiddenPumpkin';
import { ActivityLog } from '@/components/ui/ActivityLog';
import type { AuditEntry } from '@/api/client';

type LogsTabProps = {
  logItems: AuditEntry[];
  logMeta: { page: number; pageSize: number; total: number };
  logLoading: boolean;
  totalPages: number;
  loadLogs: (page?: number) => Promise<void>;
};
export default function LogsTab({ logItems, logMeta, logLoading, totalPages, loadLogs }: LogsTabProps) {
  return (
    <>
      <ActivityLog
        title="Team activity"
        description="Recent actions across this team."
        loading={logLoading}
        page={logMeta.page}
        totalPages={totalPages}
        total={logMeta.total}
        onPage={(page) => void loadLogs(page)}
        onRefresh={() => void loadLogs(logMeta.page)}
        items={logItems.map((item) => ({
          id: item.id,
          action:
            typeof item.metadata?.action === 'string' && item.action === 'server:action'
              ? item.metadata.action
              : item.action,
          createdAt: item.createdAt,
          actor: item.actorUsername || item.actorEmail || 'System',
          actorEmail: item.actorEmail,
          metadata: item.metadata,
        }))}
      />
      <HiddenPumpkin id="spell" className="ml-auto mt-2 flex" />
    </>
  );
}
