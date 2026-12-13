import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ExclamationTriangleIcon } from '@heroicons/react/24/outline';
import { useApi } from '@/api/client';
import type { PlusLocationGrace } from '@/api/domains/billing';
import { useAuth } from '@/providers/AuthProvider';
import { useTenants } from '@/providers/TenantProvider';

function daysLeft(until: string) {
  return Math.max(0, Math.ceil((new Date(until).getTime() - Date.now()) / (24 * 60 * 60 * 1000)));
}

export function PlusLocationGraceNotice() {
  const { token } = useAuth();
  const { selectedTenantId } = useTenants();
  const api = useApi(useCallback(() => token, [token]));
  const [grace, setGrace] = useState<PlusLocationGrace | null>(null);

  useEffect(() => {
    if (!selectedTenantId) {
      setGrace(null);
      return;
    }
    let active = true;
    const load = async () => {
      try {
        const state = await api.billing.plusLocationGrace(selectedTenantId);
        if (active) setGrace(state);
      } catch {
        if (active) setGrace(null);
      }
    };
    void load();
    const timer = window.setInterval(() => {
      if (!document.hidden) void load();
    }, 60_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [api, selectedTenantId]);

  if (!grace || grace.plus || !grace.servers.length) return null;
  const expired = grace.expired;
  const remaining = grace.graceUntil ? daysLeft(grace.graceUntil) : null;
  return (
    <div
      role="status"
      className={
        expired
          ? 'border-b border-red-300 bg-red-50 text-red-950 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-100'
          : 'border-b border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-100'
      }
    >
      <div className="mx-auto flex w-full max-w-screen-xl flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 text-sm sm:px-8">
        <ExclamationTriangleIcon className="size-5 shrink-0" />
        <p className="min-w-0 flex-1">
          {expired
            ? `Plus ended. ${grace.servers.length} ${grace.servers.length === 1 ? 'server is' : 'servers are'} suspended in Plus-only locations. Move ${grace.servers.length === 1 ? 'it' : 'them'} to a standard location or delete ${grace.servers.length === 1 ? 'it' : 'them'}.`
            : `Plus ended. Move or delete ${grace.servers.length === 1 ? 'your server' : 'your servers'} in Plus-only locations${grace.graceUntil ? ` by ${new Date(grace.graceUntil).toLocaleDateString()}` : ''}${remaining !== null ? ` (${remaining} ${remaining === 1 ? 'day' : 'days'} left)` : ''}.`}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {grace.servers.slice(0, 3).map((server) => (
            <Link
              key={server.id}
              to={`/server/${server.id}/settings`}
              className="rounded-md border border-current/20 px-2 py-1 text-xs font-medium hover:underline"
            >
              {server.name}
            </Link>
          ))}
          <Link to="/servers" className="text-xs font-semibold underline underline-offset-4">
            Review servers
          </Link>
        </div>
      </div>
    </div>
  );
}
