import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { PlusIcon } from '@heroicons/react/24/outline';

export function ServersToolbar({
  serverCount,
  canCreateServers,
  openCreateModal,
}: {
  serverCount: number;
  canCreateServers: boolean;
  openCreateModal: () => Promise<void>;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        <h1 className="text-xl font-semibold text-neutral-900 dark:text-neutral-100">Servers</h1>
        <Badge>{serverCount}</Badge>
      </div>
      {canCreateServers && (
        <Button onClick={openCreateModal} leftIcon={<PlusIcon className="h-4 w-4" />} className="shrink-0">
          Create server
        </Button>
      )}
    </div>
  );
}
