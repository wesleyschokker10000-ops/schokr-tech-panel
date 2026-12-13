import React from 'react';
import { DropdownScrollArea } from '@/components/ui/DropdownScrollArea';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTenants } from '@/providers/TenantProvider';
import { useDataCache } from '@/providers/DataCacheProvider';
import { cn } from '@/utils/cn';
import { ChevronUpDownIcon, ServerStackIcon, Squares2X2Icon } from '@heroicons/react/24/outline';

/**
 * Header server switcher. Mirrors {@link TenantSelector}'s morphing-panel UI but
 * adds a small icon "chip" before the name, and only renders on `/server/:id` pages.
 * Switching preserves the current sub-section (console/files/…) on the target server.
 */
export function ServerSelector({ variant = 'nav' }: { variant?: 'nav' | 'crumb' } = {}) {
  const { selectedTenantId } = useTenants();
  const { cache, refreshServers } = useDataCache();
  const location = useLocation();
  const navigate = useNavigate();

  const serverId = React.useMemo(() => location.pathname.match(/^\/server\/([^/]+)/)?.[1] ?? null, [location.pathname]);
  // Sub-section after the id (e.g. "files" from /server/abc/files/…), preserved on switch.
  const section = React.useMemo(
    () =>
      location.pathname
        .replace(/^\/server\/[^/]+/, '')
        .split('/')
        .find(Boolean) ?? '',
    [location.pathname],
  );

  const servers = React.useMemo(
    () => (selectedTenantId ? cache.servers[selectedTenantId] : undefined) ?? [],
    [selectedTenantId, cache.servers],
  );
  const current = servers.find((s) => s.id === serverId) ?? null;
  const displayName = current?.name || serverId || 'Server';
  const others = servers.filter((s) => s.id !== serverId);

  // If we landed straight on a server page before the list was cached, fetch it.
  React.useEffect(() => {
    if (selectedTenantId && servers.length === 0) void refreshServers(selectedTenantId);
  }, [selectedTenantId, servers.length, refreshServers]);

  const [open, setOpen] = React.useState(false);
  const containerRef = React.useRef<HTMLDivElement>(null);
  const spaceRef = React.useRef<HTMLButtonElement>(null);
  const [menuHeight, setMenuHeight] = React.useState(320);
  const contentRef = React.useRef<HTMLDivElement>(null);
  const [dims, setDims] = React.useState({ cw: 140, ch: 30, oh: 200, ow: 180 });

  // Re-measure closed size (cw/ch) and expanded size (oh/ow) when the list or name changes.
  React.useLayoutEffect(() => {
    function measure() {
      const s = spaceRef.current;
      const c = contentRef.current;
      if (!s || !c) return;
      setMenuHeight(Math.max(0, Math.min(320, window.innerHeight - s.getBoundingClientRect().bottom - 52)));
      setDims((prev) => {
        const cw = Math.ceil(s.getBoundingClientRect().width);
        const ch = Math.ceil(s.getBoundingClientRect().height);
        const oh = c.scrollHeight;
        const ow = Math.min(Math.max(cw, c.scrollWidth), 320);
        if (prev.cw === cw && prev.ch === ch && prev.oh === oh && prev.ow === ow) return prev;
        return { cw, ch, oh, ow };
      });
    }
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [servers, displayName, serverId, menuHeight]);

  React.useEffect(() => {
    if (!open) return;
    function onMouse(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', onMouse);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onMouse);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (!serverId) return null;

  const ease = 'cubic-bezier(0.16,1,0.3,1)';
  const openWidth = Math.max(dims.ow, 180);

  function switchTo(id: string) {
    setOpen(false);
    void navigate(`/server/${id}${section ? `/${section}` : ''}`);
  }

  return (
    <div ref={containerRef} className={cn('relative', open ? 'z-50' : 'z-10')}>
      {/* Invisible space-holder — reserves the closed layout size (must mirror the trigger). */}
      <button
        ref={spaceRef}
        tabIndex={-1}
        aria-hidden="true"
        className={cn(
          'flex items-center invisible pointer-events-none select-none',
          variant === 'crumb' ? 'gap-1 px-1 py-0.5 rounded-md' : 'gap-1.5 pl-1.5 pr-2 py-1 rounded-md',
        )}
      >
        {variant === 'nav' ? <span className="h-6 w-6 rounded shrink-0" /> : null}
        <span data-no-i18n className="text-sm font-medium max-w-[160px] truncate">
          {displayName}
        </span>
        <ChevronUpDownIcon className="size-3.5 shrink-0" />
      </button>

      {/* The single morphing element, absolutely positioned over the space-holder. */}
      <div
        className="absolute top-0 left-0 overflow-hidden"
        style={{
          width: dims.cw > 0 ? (open ? openWidth : dims.cw) : undefined,
          height: dims.ch > 0 ? (open ? dims.oh : dims.ch) : undefined,
          borderRadius: 6,
          background: open ? 'var(--team-panel-bg)' : 'transparent',
          backdropFilter: open ? 'blur(14px)' : 'none',
          WebkitBackdropFilter: open ? 'blur(14px)' : 'none',
          boxShadow: open ? 'var(--team-panel-shadow)' : 'none',
          transition: [
            `width 280ms ${ease}`,
            `height 280ms ${ease}`,
            `border-radius 260ms ${ease}`,
            'background 220ms ease',
            'box-shadow 220ms ease',
          ].join(', '),
        }}
      >
        <div ref={contentRef}>
          {/* Trigger — matches the closed appearance: icon chip + current server name. */}
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            className={cn(
              'flex items-center w-full transition-colors cursor-pointer select-none',
              variant === 'crumb' ? 'gap-1 px-1 py-0.5 rounded-md' : 'gap-1.5 pl-1.5 pr-2 py-1 rounded-t-md',
              open
                ? 'hover:bg-black/[0.04] dark:hover:bg-white/[0.05]'
                : 'hover:bg-neutral-200/60 dark:hover:bg-neutral-800/60',
            )}
          >
            {variant === 'nav' ? (
              <span className="grid place-items-center h-6 w-6 rounded shrink-0 border border-neutral-300 bg-neutral-200 text-neutral-500 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-400">
                <ServerStackIcon strokeWidth={2} className="h-3.5 w-3.5" />
              </span>
            ) : null}
            <span
              data-no-i18n
              className={cn(
                'text-sm font-medium flex-1 text-left max-w-[160px] truncate',
                variant === 'crumb'
                  ? 'text-neutral-800 dark:text-neutral-200'
                  : 'text-neutral-700 dark:text-neutral-300',
              )}
            >
              {displayName}
            </span>
            <ChevronUpDownIcon className="size-3.5 shrink-0 text-neutral-400 dark:text-neutral-500" />
          </button>

          {/* Reachable only once expanded. */}
          <div inert={!open} style={{ pointerEvents: open ? 'auto' : 'none' }}>
            <DropdownScrollArea maxHeight={menuHeight}>
              <div className="space-y-0.5">
                {others.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => switchTo(s.id)}
                    className={cn(
                      'w-full flex items-center gap-1.5 px-1.5 py-1 cursor-pointer transition-colors duration-100',
                      'hover:bg-black/[0.05] dark:hover:bg-white/[0.06]',
                    )}
                  >
                    <span className="grid place-items-center h-5 w-5 rounded-md shrink-0 bg-neutral-200/70 text-neutral-400 dark:bg-neutral-800/70 dark:text-neutral-500">
                      <ServerStackIcon strokeWidth={2} className="h-3 w-3" />
                    </span>
                    <span className="text-sm truncate text-left font-medium text-neutral-600 dark:text-neutral-400">
                      {s.name || s.id}
                    </span>
                  </button>
                ))}
                {others.length === 0 && (
                  <div className="px-2 py-1 text-sm text-neutral-400 dark:text-neutral-500 whitespace-nowrap">
                    No other servers
                  </div>
                )}
              </div>
            </DropdownScrollArea>

            <button
              type="button"
              onClick={() => {
                setOpen(false);
                void navigate('/servers');
              }}
              className="w-full flex items-center gap-2 px-2 py-1 rounded-b-md border-t border-neutral-200 dark:border-neutral-800 cursor-pointer transition-colors duration-100 hover:bg-black/[0.05] dark:hover:bg-white/[0.06]"
            >
              <Squares2X2Icon strokeWidth={2} className="h-3.5 w-3.5 shrink-0 text-neutral-400 dark:text-neutral-500" />
              <span className="text-sm font-medium text-neutral-500 dark:text-neutral-400 whitespace-nowrap">
                All servers
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
