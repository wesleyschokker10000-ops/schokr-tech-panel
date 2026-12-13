import React from 'react';
import { DropdownScrollArea } from '@/components/ui/DropdownScrollArea';
import { useTenants } from '@/providers/TenantProvider';
import { cn } from '@/utils/cn';
import { ChevronUpDownIcon, PlusIcon } from '@heroicons/react/24/outline';

export function TenantSelector({
  onCreateNew,
  variant = 'nav',
}: {
  onCreateNew: () => void;
  variant?: 'nav' | 'crumb';
}) {
  const { selectedTenantId, tenants, setSelectedTenantId } = useTenants();
  const [open, setOpen] = React.useState(false);
  const containerRef = React.useRef<HTMLDivElement>(null);
  // Invisible space-holder keeps the navbar layout stable at the closed size
  const spaceRef = React.useRef<HTMLButtonElement>(null);
  // Inner content div — measured to get the full expanded height
  const [menuHeight, setMenuHeight] = React.useState(320);
  const contentRef = React.useRef<HTMLDivElement>(null);
  const [dims, setDims] = React.useState({ cw: 120, ch: 30, oh: 200 });

  const currentTenant = tenants.find((t) => t.id === selectedTenantId);
  const displayName = currentTenant?.name.replace('Default', 'Default team') ?? 'Select team';

  // Re-measure whenever the team name or list changes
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
        if (prev.cw === cw && prev.ch === ch && prev.oh === oh) return prev;
        return { cw, ch, oh };
      });
    }
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [tenants, displayName, selectedTenantId, menuHeight]);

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

  const ease = 'cubic-bezier(0.16,1,0.3,1)';

  return (
    <div ref={containerRef} className={cn('relative', open ? 'z-50' : 'z-10')}>
      {/* Invisible space-holder — purely for measuring and holding layout space */}
      <button
        ref={spaceRef}
        tabIndex={-1}
        aria-hidden="true"
        className={cn(
          'flex items-center invisible pointer-events-none select-none',
          variant === 'crumb' ? 'gap-1 px-1 py-0.5 rounded-md' : 'gap-1.5 pl-2 pr-2 py-1 rounded-md',
        )}
      >
        <span data-no-i18n className="text-sm font-medium max-w-[80px] sm:max-w-[200px] truncate">
          {displayName}
        </span>
        <ChevronUpDownIcon className="size-3.5 shrink-0" />
      </button>

      {/* The one element that morphs — sits absolute over the space-holder */}
      <div
        className="absolute top-0 left-0 overflow-hidden"
        style={{
          width: dims.cw > 0 ? (open ? 150 : dims.cw) : undefined,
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
            'border-color 220ms ease',
            'box-shadow 220ms ease',
          ].join(', '),
        }}
      >
        <div ref={contentRef}>
          {/* Header — identical styling to the original trigger so it looks the same when closed */}
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            aria-label={`Switch team, current team: ${displayName}`}
            className={cn(
              'flex items-center w-full transition-colors cursor-pointer select-none',
              variant === 'crumb' ? 'gap-1 px-1 py-0.5 rounded-md' : 'gap-1.5 pl-2 pr-2 py-1 rounded-t-md',
              open
                ? 'hover:bg-black/[0.04] dark:hover:bg-white/[0.05]'
                : 'hover:bg-neutral-200/60 dark:hover:bg-neutral-800/60',
            )}
          >
            <span
              data-no-i18n
              className={cn(
                'text-sm font-medium min-w-0 flex-1 text-left truncate',
                variant === 'crumb'
                  ? 'text-neutral-800 dark:text-neutral-200'
                  : 'text-neutral-700 dark:text-neutral-300',
              )}
            >
              {displayName}
            </span>
            <ChevronUpDownIcon className="size-3.5 shrink-0 text-neutral-400 dark:text-neutral-500" />
          </button>

          {/* Everything below is only reachable once the panel has expanded */}
          <div inert={!open} style={{ pointerEvents: open ? 'auto' : 'none' }}>
            <DropdownScrollArea maxHeight={menuHeight}>
              <div className="space-y-0.5">
                {tenants
                  .filter((t) => t.id !== selectedTenantId)
                  .map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        setSelectedTenantId(t.id);
                        setOpen(false);
                      }}
                      className={cn(
                        'w-full flex items-center justify-between gap-1.5 px-2 py-1 cursor-pointer transition-colors duration-100',
                        'hover:bg-black/[0.05] dark:hover:bg-white/[0.06]',
                      )}
                    >
                      <span
                        className={cn('text-sm truncate text-left font-medium text-neutral-600 dark:text-neutral-400')}
                      >
                        {t.name.replace('Default', 'Default team')}
                      </span>
                    </button>
                  ))}
              </div>
            </DropdownScrollArea>

            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onCreateNew();
              }}
              className="w-full flex items-center gap-2 px-2 py-1 rounded-b-md border-t border-neutral-200 dark:border-neutral-800 cursor-pointer transition-colors duration-100 hover:bg-black/[0.05] dark:hover:bg-white/[0.06]"
            >
              <PlusIcon strokeWidth={2} className="h-3.5 w-3.5 shrink-0 text-neutral-400 dark:text-neutral-500" />
              <span className="text-sm font-medium text-neutral-500 dark:text-neutral-400 whitespace-nowrap">
                Create new team
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
