import { useAuth } from '@/providers/AuthProvider';
import { useTenants } from '@/providers/TenantProvider';
import { useApi } from '@/api/client';
import type { AddonSoftware } from '@heliactyl/types/addons';
import { MobileSectionNav } from '@/components/layout/MobileSectionNav';
import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { cn } from '@/utils/cn';
import { useRoleAccess } from '@/providers/RoleAccessProvider';
import {
  CommandLineIcon,
  ServerStackIcon,
  FolderIcon,
  CloudArrowDownIcon,
  ArrowsPointingOutIcon,
  ClockIcon,
  AdjustmentsHorizontalIcon,
  GlobeAltIcon,
  ChartPieIcon,
  Cog6ToothIcon,
  QueueListIcon,
  ChartBarIcon,
  PuzzlePieceIcon,
  CubeIcon,
} from '@heroicons/react/24/outline';

interface ServerSidebarProps {
  serverId: string;
  serverName: string;
}

export function ServerSidebar({ serverId, serverName }: ServerSidebarProps) {
  const { pathname } = useLocation();
  const { can } = useRoleAccess();
  const { token } = useAuth();
  const { selectedTenantId } = useTenants();
  const getToken = React.useCallback(() => token, [token]);
  const api = useApi(getToken);
  const [software, setSoftware] = React.useState<AddonSoftware | null>(null);
  const canFiles = can('servers:files', { serverId });
  const canView = can('servers:view', { serverId });
  const [minecraft, setMinecraft] = React.useState(false);
  const [softwareRevision, setSoftwareRevision] = React.useState(0);
  React.useEffect(() => {
    const onChange = (event: Event) => {
      if ((event as CustomEvent<{ serverId: string }>).detail?.serverId === serverId) setSoftwareRevision((n) => n + 1);
    };
    window.addEventListener('server-software-change', onChange);
    return () => window.removeEventListener('server-software-change', onChange);
  }, [serverId]);
  React.useEffect(() => {
    let active = true;
    if (selectedTenantId && (canView || canFiles)) {
      const request = canView
        ? api.servers.software(selectedTenantId, serverId)
        : api.servers
            .addonEnvironment(selectedTenantId, serverId)
            .then((data) => ({ minecraft: !!data.software, addons: data.software }));
      request
        .then((data) => {
          if (active) {
            setMinecraft(data.minecraft);
            setSoftware(data.addons);
          }
        })
        .catch(() => {
          if (active) {
            setMinecraft(false);
            setSoftware(null);
          }
        });
    }
    return () => {
      active = false;
    };
  }, [api.servers, selectedTenantId, serverId, canView, canFiles, softwareRevision]);
  const linkRefs = React.useRef(new Map<string, HTMLAnchorElement>());
  const [indicator, setIndicator] = React.useState({ top: 0, height: 0, visible: false });

  const navItems = React.useMemo(
    () => [
      {
        to: `/server/${serverId}`,
        label: 'Console',
        icon: <CommandLineIcon strokeWidth={2} className="h-4 w-4 shrink-0" />,
        aliases: [`/server/${serverId}/console`],
        permission: 'servers:console',
      },
      {
        to: `/server/${serverId}/analytics`,
        label: 'Analytics',
        icon: <ChartBarIcon strokeWidth={2} className="h-4 w-4 shrink-0" />,
        startsWith: [`/server/${serverId}/analytics`],
        permission: 'servers:view',
      },
      {
        to: `/server/${serverId}/files`,
        label: 'Files',
        icon: <FolderIcon strokeWidth={2} className="h-4 w-4 shrink-0" />,
        startsWith: [`/server/${serverId}/files`],
        permission: 'servers:files',
      },
      {
        to: `/server/${serverId}/backups`,
        label: 'Backups',
        icon: <CloudArrowDownIcon strokeWidth={2} className="h-4 w-4 shrink-0" />,
        startsWith: [`/server/${serverId}/backups`],
        permission: 'servers:backups',
      },
      {
        to: `/server/${serverId}/snapshots`,
        label: 'Snapshots',
        icon: <ArrowsPointingOutIcon strokeWidth={2} className="h-4 w-4 shrink-0" />,
        startsWith: [`/server/${serverId}/snapshots`],
        permission: 'servers:snapshots',
      },
      {
        to: `/server/${serverId}/schedules`,
        label: 'Schedules',
        icon: <ClockIcon strokeWidth={2} className="h-4 w-4 shrink-0" />,
        startsWith: [`/server/${serverId}/schedules`],
        permission: 'servers:schedules',
      },
      {
        to: `/server/${serverId}/startup`,
        label: 'Startup',
        icon: <AdjustmentsHorizontalIcon strokeWidth={2} className="h-4 w-4 shrink-0" />,
        startsWith: [`/server/${serverId}/startup`],
        permission: 'servers:startup',
      },
      {
        to: `/server/${serverId}/network`,
        label: 'Network',
        icon: <GlobeAltIcon strokeWidth={2} className="h-4 w-4 shrink-0" />,
        startsWith: [`/server/${serverId}/network`],
        permission: 'servers:network',
      },
      {
        to: `/server/${serverId}/resources`,
        label: 'Resources',
        icon: <ChartPieIcon strokeWidth={2} className="h-4 w-4 shrink-0" />,
        startsWith: [`/server/${serverId}/resources`],
        permission: 'servers:resources',
      },
      {
        to: `/server/${serverId}/settings`,
        label: 'Settings',
        icon: <Cog6ToothIcon strokeWidth={2} className="h-4 w-4 shrink-0" />,
        startsWith: [`/server/${serverId}/settings`],
        permission: 'servers:settings',
      },
      {
        to: `/server/${serverId}/activity`,
        label: 'Activity',
        icon: <QueueListIcon className="h-4 w-4 shrink-0" />,
        startsWith: [`/server/${serverId}/activity`],
        permission: 'servers:activity',
      },
      ...(minecraft
        ? [
            {
              to: `/server/${serverId}/software`,
              label: 'Software',
              icon: <CubeIcon className="h-4 w-4 shrink-0" />,
              startsWith: [`/server/${serverId}/software`],
              permission: 'servers:view',
            },
          ]
        : []),
      ...(software
        ? [
            {
              to: `/server/${serverId}/${software.kind}`,
              label: software.kind === 'plugins' ? 'Plugins' : 'Mods',
              icon: <PuzzlePieceIcon className="h-4 w-4 shrink-0" />,
              startsWith: [`/server/${serverId}/${software.kind}`],
              permission: 'servers:files',
            },
          ]
        : []),
    ],
    [serverId, software, minecraft],
  );

  const visibleNavItems = React.useMemo(
    () => navItems.filter((item) => can(item.permission, { serverId })),
    [navItems, can, serverId],
  );

  const isItemActive = (item: (typeof navItems)[number]) => {
    const aliases = item.aliases ?? [];
    const starts = item.startsWith ?? [];
    return pathname === item.to || aliases.includes(pathname) || starts.some((p) => pathname.startsWith(p));
  };

  React.useLayoutEffect(() => {
    function update() {
      const activeItem = visibleNavItems.find((item) => isItemActive(item));
      if (!activeItem) {
        setIndicator((s) => (s.visible ? { ...s, visible: false } : s));
        return;
      }
      const el = linkRefs.current.get(activeItem.to);
      if (!el) {
        setIndicator((s) => (s.visible ? { ...s, visible: false } : s));
        return;
      }
      setIndicator((prev) => {
        const next = { top: el.offsetTop, height: el.offsetHeight, visible: true };
        if (prev.top === next.top && prev.height === next.height && prev.visible === next.visible) return prev;
        return next;
      });
    }
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, [pathname, visibleNavItems]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <aside
      className={cn(
        'app-sidebar bg-white dark:bg-neutral-950 z-30',
        'border-b border-neutral-200 dark:border-neutral-800',
        'md:w-52 md:shrink-0 md:border-b-0 md:overflow-y-auto md:self-start',
      )}
    >
      {/* Mobile: horizontal scrollable strip */}
      <MobileSectionNav
        label={serverName}
        items={visibleNavItems}
        active={visibleNavItems.find(isItemActive)?.to ?? ''}
      />

      {/* Desktop: vertical sidebar */}
      <div className="hidden md:block p-2 space-y-1">
        {/* Server name header */}
        <div className="pb-2 mb-1 mt-1">
          <div className="flex items-center gap-2">
            <span className="grid place-items-center h-6 w-6 rounded shrink-0 border border-neutral-300 bg-neutral-200 text-neutral-500 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-400">
              <ServerStackIcon strokeWidth={2} className="h-3.5 w-3.5" />
            </span>
            <span data-no-i18n className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 truncate">
              {serverName}
            </span>
          </div>
        </div>

        {/* Nav items */}
        <nav className="space-y-0.5 pt-1 relative">
          {/* Single sliding background */}
          <div
            className="pointer-events-none absolute inset-x-0 rounded-md border border-neutral-200 bg-neutral-100 shadow-sm dark:border-neutral-700 dark:bg-neutral-800 dark:shadow-none"
            style={{
              top: indicator.top,
              height: indicator.height,
              opacity: indicator.visible ? 1 : 0,
              transition:
                'top 260ms cubic-bezier(0.16, 1, 0.3, 1), height 260ms cubic-bezier(0.16, 1, 0.3, 1), opacity 150ms ease',
            }}
          />
          {visibleNavItems.map((item, index) => {
            const active = isItemActive(item);
            return (
              <React.Fragment key={item.to}>
                {minecraft &&
                  (item.to.endsWith('/software') ||
                    (!canView && software && item.to.endsWith(`/${software.kind}`))) && (
                    <div className="relative px-2 pb-1 pt-5 text-xs font-medium text-neutral-400 dark:text-neutral-500">
                      Minecraft
                    </div>
                  )}
                <Link
                  ref={(el) => {
                    if (el) linkRefs.current.set(item.to, el);
                    else linkRefs.current.delete(item.to);
                  }}
                  to={item.to}
                  style={{ animationDelay: `${index * 30}ms` }}
                  className={cn(
                    'relative flex items-center gap-2.5 rounded-md px-2 py-1.5 text-sm cursor-pointer w-full',
                    active
                      ? 'font-medium text-neutral-900 dark:text-neutral-100'
                      : 'font-medium text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100',
                  )}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </Link>
              </React.Fragment>
            );
          })}
        </nav>
      </div>
    </aside>
  );
}
