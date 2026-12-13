import { useState, type ReactNode } from 'react';
import { ServerSelector } from '@/components/navbar/ServerSelector';
import { TenantCreateModal } from '@/components/navbar/TenantCreateModal';
import { TenantSelector } from '@/components/navbar/TenantSelector';

function Slash() {
  return <span className="text-neutral-400 select-none">/</span>;
}

/** Matches the space the selector chevron takes, so plain segments sit the same distance from each slash. */
const plainSegment = 'px-2.5';

export function ServerPageCrumb({
  group,
  section,
  trailing,
  actions,
}: {
  group: 'server' | 'Wallet' | 'Billing' | 'Team' | 'Admin';
  section: ReactNode;
  trailing?: ReactNode;
  actions?: ReactNode;
}) {
  const [createOpen, setCreateOpen] = useState(false);

  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
      <div className="-ml-1 flex min-h-8 min-w-0 flex-wrap items-center gap-1 text-sm text-neutral-600 dark:text-neutral-400">
        {group !== 'Admin' && (
          <>
            <TenantSelector variant="crumb" onCreateNew={() => setCreateOpen(true)} />
            <Slash />
          </>
        )}
        {group === 'server' ? (
          <ServerSelector variant="crumb" />
        ) : (
          <span className={`${plainSegment} font-medium text-neutral-800 dark:text-neutral-200`}>{group}</span>
        )}
        <Slash />
        {typeof section === 'string' ? (
          <span className={`${plainSegment} font-semibold text-neutral-900 dark:text-neutral-100`}>{section}</span>
        ) : (
          <span className={plainSegment}>{section}</span>
        )}
        {trailing}
      </div>
      {actions}
      {group !== 'Admin' && <TenantCreateModal open={createOpen} onClose={() => setCreateOpen(false)} />}
    </div>
  );
}
