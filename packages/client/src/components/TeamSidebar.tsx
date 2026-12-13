import { MobileSectionNav } from '@/components/layout/MobileSectionNav';
import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { cn } from '@/utils/cn';
import { ArchiveBoxIcon, UsersIcon, Cog6ToothIcon, QueueListIcon, ShieldCheckIcon } from '@heroicons/react/24/outline';

export function TeamSidebar() {
  const { pathname } = useLocation();
  const linkRefs = React.useRef(new Map<string, HTMLAnchorElement>());
  const [indicator, setIndicator] = React.useState({ top: 0, height: 0, visible: false });

  const navItems = [
    {
      to: '/team',
      label: 'Team members',
      icon: <UsersIcon className="h-4 w-4 shrink-0" />,
      aliases: ['/team/members'],
    },
    { to: '/team/roles', label: 'Roles', icon: <ShieldCheckIcon className="h-4 w-4 shrink-0" /> },
    { to: '/team/settings', label: 'Settings', icon: <Cog6ToothIcon className="h-4 w-4 shrink-0" /> },
    { to: '/team/logs', label: 'Activity', icon: <QueueListIcon className="h-4 w-4 shrink-0" /> },
    { to: '/team/snapshots', label: 'Snapshots', icon: <ArchiveBoxIcon className="h-4 w-4 shrink-0" /> },
  ];

  const isItemActive = (item: (typeof navItems)[number]) =>
    pathname === item.to || (item.aliases || []).includes(pathname);

  React.useLayoutEffect(() => {
    function update() {
      const activeItem = navItems.find((item) => isItemActive(item));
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
  }, [pathname]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <aside
      className={cn(
        'app-sidebar bg-white dark:bg-neutral-950 z-30',
        'border-b border-neutral-200 dark:border-neutral-800',
        'md:w-52 md:shrink-0 md:border-b-0 md:overflow-y-auto md:self-start',
      )}
    >
      {/* Mobile: horizontal scrollable strip */}
      <MobileSectionNav label="Team" items={navItems} active={navItems.find(isItemActive)?.to ?? ''} />

      {/* Desktop: vertical sidebar */}
      <div className="hidden md:block p-2">
        <nav className="space-y-0.5 relative">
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
          <div className="px-2 pt-1 pb-1 text-[13px] font-semibold text-neutral-500">Team</div>
          {navItems.map((item, index) => {
            const active = isItemActive(item);
            return (
              <React.Fragment key={item.to}>
                {item.to === '/team/snapshots' && (
                  <div className="px-2 pt-4 pb-1 text-[13px] font-semibold text-neutral-500">Storage &amp; Data</div>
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
