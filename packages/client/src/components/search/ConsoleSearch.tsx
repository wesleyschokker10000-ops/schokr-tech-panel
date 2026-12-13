import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useId } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApi } from '@/api/client';
import { useAuth } from '@/providers/AuthProvider';
import { useTenants } from '@/providers/TenantProvider';
import { useDataCache } from '@/providers/DataCacheProvider';
import { useRecentPages } from '@/hooks/useRecentPages';
import {
  MagnifyingGlassIcon,
  ChevronRightIcon,
  ServerStackIcon,
  DocumentTextIcon,
  ArchiveBoxIcon,
  BoltIcon,
  BuildingOfficeIcon,
  ClockIcon,
} from '@heroicons/react/24/outline';
import { PAGES } from '@/pages/home/pages';
import { cn } from '@/utils/cn';

type Group = 'pages' | 'servers' | 'files' | 'backups' | 'schedules' | 'teams' | 'recents';

interface Result {
  group: Group;
  key: string;
  title: string;
  subtitle?: string;
  to: string;
  teamId?: string;
}

interface ServerResources {
  files: { name: string }[];
  backups: { name: string }[];
  schedules: { name: string }[];
}

const groupIcon = (group: Group) => {
  switch (group) {
    case 'pages':
      return <DocumentTextIcon className="h-4 w-4" />;
    case 'servers':
      return <ServerStackIcon className="h-4 w-4" />;
    case 'files':
      return <DocumentTextIcon className="h-4 w-4" />;
    case 'backups':
      return <ArchiveBoxIcon className="h-4 w-4" />;
    case 'schedules':
      return <BoltIcon className="h-4 w-4" />;
    case 'teams':
      return <BuildingOfficeIcon className="h-4 w-4" />;
    case 'recents':
      return <ClockIcon className="h-4 w-4" />;
  }
};

export function ConsoleSearch({
  presentation = 'inline',
  onClose,
}: {
  presentation?: 'inline' | 'dialog';
  onClose?: () => void;
}) {
  const inDialog = presentation === 'dialog';
  const listId = useId();
  const { token } = useAuth();
  const getToken = useCallback(() => token, [token]);
  const api = useApi(getToken);
  const { tenants, selectedTenantId, setSelectedTenantId } = useTenants();
  const { cache } = useDataCache();
  const { recent } = useRecentPages();
  const navigate = useNavigate();

  const [q, setQ] = useState('');
  const [open, setOpen] = useState(inDialog);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const rowRefs = useRef(new Map<string, HTMLButtonElement>());
  const [resourceState, setResourceState] = useState<{ tenantId: string; items: Record<string, ServerResources> }>({
    tenantId: '',
    items: {},
  });
  const resources = useMemo(
    () => (resourceState.tenantId === selectedTenantId ? resourceState.items : {}),
    [resourceState, selectedTenantId],
  );
  const [loadingResources, setLoadingResources] = useState(false);
  const resourcesRef = useRef(resources);
  resourcesRef.current = resources;
  const pendingResources = useRef(new Map<string, Promise<ServerResources>>());
  const serverList = useMemo(
    () => (selectedTenantId ? cache.servers[selectedTenantId] || [] : []),
    [cache.servers, selectedTenantId],
  );

  const serverName = useMemo(() => {
    const map: Record<string, string> = {};
    for (const s of serverList) map[s.id] = s.name;
    return map;
  }, [serverList]);

  useEffect(() => {
    if (!selectedTenantId || !open || !q.trim()) {
      setLoadingResources(false);
      return;
    }
    const tenantId = selectedTenantId;
    let cancelled = false;
    setLoadingResources(false);
    const timer = setTimeout(() => {
      const missing = serverList.filter((server) => !resourcesRef.current[server.id]);
      if (!missing.length) return;
      setLoadingResources(true);
      let index = 0;
      const worker = async () => {
        while (index < missing.length) {
          if (cancelled) return;
          const server = missing[index++];
          const key = `${tenantId}:${server.id}`;
          let request = pendingResources.current.get(key);
          if (!request) {
            request = Promise.allSettled([
              api.servers.filesList(tenantId, server.id),
              api.servers.backupsList(tenantId, server.id),
              api.servers.schedulesList(tenantId, server.id),
            ]).then(([files, backups, schedules]) => ({
              files: files.status === 'fulfilled' ? files.value.items.map((file) => ({ name: file.name })) : [],
              backups:
                backups.status === 'fulfilled'
                  ? (backups.value.items || []).map((backup) => ({ name: backup.name }))
                  : [],
              schedules:
                schedules.status === 'fulfilled'
                  ? (schedules.value.items || []).map((schedule) => ({ name: schedule.name }))
                  : [],
            }));
            pendingResources.current.set(key, request);
            void request.finally(() => pendingResources.current.delete(key));
          }
          const value = await request;
          if (!cancelled)
            setResourceState((previous) => ({
              tenantId,
              items: { ...(previous.tenantId === tenantId ? previous.items : {}), [server.id]: value },
            }));
        }
      };
      void Promise.all(Array.from({ length: Math.min(3, missing.length) }, worker)).finally(() => {
        if (!cancelled) setLoadingResources(false);
      });
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [selectedTenantId, open, q, serverList, api]);

  useEffect(() => {
    if (inDialog) inputRef.current?.focus();
  }, [inDialog]);

  useEffect(() => {
    if (inDialog) return;
    const onKey = (event: KeyboardEvent) => {
      const editable = (event.target as HTMLElement)?.closest('input, textarea, select, [contenteditable="true"]');
      if ((event.key.toLowerCase() === 'k' && (event.metaKey || event.ctrlKey)) || (event.key === '/' && !editable)) {
        event.preventDefault();
        inputRef.current?.focus();
        setOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [inDialog]);

  const tokens = useMemo(() => q.trim().toLowerCase().split(/\s+/).filter(Boolean), [q]);
  const matchText = useCallback((text: string) => tokens.every((part) => text.toLowerCase().includes(part)), [tokens]);

  const serverSuggestions = useMemo<Result[]>(() => {
    return serverList
      .filter((s) => matchText(s.name))
      .slice(0, 6)
      .map((s) => ({
        group: 'servers' as const,
        key: 'server:' + s.id,
        title: s.name,
        to: `/server/${s.id}`,
      }));
  }, [serverList, matchText]);

  const fileSuggestions = useMemo<Result[]>(() => {
    const out: Result[] = [];
    for (const [id, res] of Object.entries(resources)) {
      if (!serverName[id]) continue;
      for (const f of res.files) {
        if (!matchText(f.name)) continue;
        out.push({
          group: 'files',
          key: 'file:' + id + ':' + f.name,
          title: f.name,
          subtitle: serverName[id],
          to: `/server/${id}/files`,
        });
        if (out.length >= 8) return out;
      }
    }
    return out;
  }, [resources, serverName, matchText]);

  const backupSuggestions = useMemo<Result[]>(() => {
    const out: Result[] = [];
    for (const [id, res] of Object.entries(resources)) {
      if (!serverName[id]) continue;
      for (const b of res.backups) {
        if (!matchText(b.name)) continue;
        out.push({
          group: 'backups',
          key: 'backup:' + id + ':' + b.name,
          title: b.name,
          subtitle: serverName[id],
          to: `/server/${id}/backups`,
        });
        if (out.length >= 6) return out;
      }
    }
    return out;
  }, [resources, serverName, matchText]);

  const scheduleSuggestions = useMemo<Result[]>(() => {
    const out: Result[] = [];
    for (const [id, res] of Object.entries(resources)) {
      if (!serverName[id]) continue;
      for (const s of res.schedules) {
        if (!matchText(s.name)) continue;
        out.push({
          group: 'schedules',
          key: 'schedule:' + id + ':' + s.name,
          title: s.name,
          subtitle: serverName[id],
          to: `/server/${id}/schedules`,
        });
        if (out.length >= 6) return out;
      }
    }
    return out;
  }, [resources, serverName, matchText]);

  const teamSuggestions = useMemo<Result[]>(() => {
    return (tenants || [])
      .filter((t) => matchText(t.name))
      .slice(0, 4)
      .map((t) => ({
        group: 'teams' as const,
        key: 'team:' + t.id,
        title: t.name,
        to: '/servers',
        teamId: t.id,
      }));
  }, [tenants, matchText]);

  const recentSuggestions = useMemo<Result[]>(() => {
    return recent
      .filter((r) => matchText([r.label, r.path].join(' ')))
      .slice(0, 5)
      .map((r) => ({
        group: 'recents' as const,
        key: 'recent:' + r.path,
        title: r.label,
        to: r.path,
      }));
  }, [recent, matchText]);

  const pageSuggestions = useMemo<Result[]>(
    () =>
      !tokens.length
        ? []
        : PAGES.filter((page) => matchText([page.label, page.description, ...(page.keywords || [])].join(' '))).map(
            (page) => ({
              group: 'pages',
              key: `page:${page.to}`,
              title: page.label,
              subtitle: page.description,
              to: page.to,
            }),
          ),
    [tokens, matchText],
  );

  const results = useMemo<Result[]>(() => {
    return [
      ...serverSuggestions,
      ...fileSuggestions,
      ...backupSuggestions,
      ...scheduleSuggestions,
      ...teamSuggestions,
      ...pageSuggestions,
      ...recentSuggestions,
    ];
  }, [
    serverSuggestions,
    fileSuggestions,
    backupSuggestions,
    scheduleSuggestions,
    teamSuggestions,
    pageSuggestions,
    recentSuggestions,
  ]);

  useEffect(() => {
    setActive(0);
  }, [q, open, selectedTenantId]);

  useEffect(() => {
    const onDocDown = (e: MouseEvent) => {
      if (!inDialog && panelRef.current && !panelRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDocDown);
    return () => document.removeEventListener('mousedown', onDocDown);
  }, [inDialog]);

  useEffect(() => {
    setActive((previous) => Math.min(previous, Math.max(results.length - 1, 0)));
  }, [results.length]);
  const activeKey = results[active]?.key;

  useLayoutEffect(() => {
    if (!open || !activeKey) return;
    const el = rowRefs.current.get(activeKey);
    const scroller = scrollerRef.current;
    if (!el || !scroller) return;
    if (el.offsetTop < scroller.scrollTop) scroller.scrollTop = el.offsetTop;
    else if (el.offsetTop + el.offsetHeight > scroller.scrollTop + scroller.clientHeight)
      scroller.scrollTop = el.offsetTop + el.offsetHeight - scroller.clientHeight;
  }, [activeKey, open, results]);

  const activate = (r: Result) => {
    if (r.teamId) {
      setSelectedTenantId(r.teamId);
      void navigate('/servers');
    } else {
      void navigate(r.to);
    }
    setOpen(false);
    setQ('');
    onClose?.();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
      inputRef.current?.blur();
      onClose?.();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((i) => Math.min(i + 1, Math.max(results.length - 1, 0)));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (results[active]) activate(results[active]);
    }
  };

  const renderRow = (r: Result) => (
    <button
      key={r.key}
      type="button"
      role="option"
      id={`${listId}-${results.indexOf(r)}`}
      aria-selected={activeKey === r.key}
      ref={(el) => {
        if (el) rowRefs.current.set(r.key, el);
        else rowRefs.current.delete(r.key);
      }}
      onMouseEnter={() => setActive(results.indexOf(r))}
      onClick={() => activate(r)}
      className={cn(
        'relative flex w-full items-center gap-2.5 px-3 py-2 text-left hover:bg-neutral-100 dark:hover:bg-neutral-800',
        activeKey === r.key && 'bg-neutral-100 dark:bg-neutral-800',
      )}
    >
      <span className="shrink-0 text-neutral-400 dark:text-neutral-500">{groupIcon(r.group)}</span>
      <div className="min-w-0 flex-1">
        <div
          data-no-i18n={r.group !== 'pages' && r.group !== 'recents' ? true : undefined}
          className="truncate text-sm font-medium text-neutral-900 dark:text-neutral-100"
        >
          {r.title}
        </div>
        {r.subtitle && (
          <div
            data-no-i18n={r.group !== 'pages' ? true : undefined}
            className="truncate text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5"
          >
            {r.subtitle}
          </div>
        )}
      </div>
      <ChevronRightIcon className="h-3.5 w-3.5 shrink-0 text-neutral-400 dark:text-neutral-500" />
    </button>
  );

  return (
    <div ref={panelRef} className="relative w-full">
      <div
        className={cn(
          'rounded-lg border-2 p-1 transition-colors',
          'border-neutral-200 dark:border-neutral-900',
          open && 'border-neutral-300 dark:border-neutral-800',
        )}
      >
        <div className="flex flex-1 items-center gap-2 rounded-md bg-neutral-100 px-3 shadow-sm dark:bg-neutral-800">
          <MagnifyingGlassIcon className="h-4 w-4 shrink-0 text-neutral-500 dark:text-neutral-400" />
          <input
            ref={inputRef}
            role="combobox"
            aria-label="Search pages, teams, servers and server resources"
            aria-expanded={open && (inDialog || Boolean(q.trim()))}
            aria-controls={open && (inDialog || q.trim()) ? listId : undefined}
            aria-activedescendant={open && activeKey && (inDialog || q.trim()) ? `${listId}-${active}` : undefined}
            aria-autocomplete="list"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            onKeyDown={onKeyDown}
            placeholder="Search"
            className="h-9 w-full min-w-0 bg-transparent text-sm text-neutral-900 outline-none placeholder:text-neutral-400 dark:text-neutral-100 dark:placeholder:text-neutral-500"
          />
          <span className="hidden items-center gap-1 md:flex">
            <kbd className="inline-flex h-5 w-fit min-w-5 items-center justify-center rounded-sm border border-neutral-200 bg-neutral-50 px-1 font-sans text-xs font-medium text-neutral-600 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-400">
              ⌘
            </kbd>
            <kbd className="inline-flex h-5 w-fit min-w-5 items-center justify-center rounded-sm border border-neutral-200 bg-neutral-50 px-1 font-sans text-xs font-medium text-neutral-600 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-400">
              K
            </kbd>
          </span>
        </div>
      </div>

      {open && (inDialog || q.trim()) && results.length > 0 && (
        <div
          className={cn(
            'mt-2 overflow-hidden rounded-lg border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900',
            !inDialog && 'animate-modal-in absolute left-0 right-0 z-30 origin-top shadow-xl',
          )}
        >
          <div
            ref={scrollerRef}
            id={listId}
            role="listbox"
            aria-label="Search results"
            className="relative max-h-[min(380px,50dvh)] divide-y divide-neutral-100 overflow-y-auto dark:divide-neutral-800/70"
          >
            {results.map(renderRow)}
          </div>
        </div>
      )}

      {open && q.trim() && loadingResources && results.length > 0 && (
        <p role="status" className={cn('mt-2 text-xs text-neutral-500 dark:text-neutral-400', !inDialog && 'sr-only')}>
          Searching server files, backups and schedules…
        </p>
      )}
      {open && (inDialog || q.trim()) && results.length === 0 && (
        <div
          id={listId}
          role="listbox"
          aria-label="Search results"
          className={cn(
            'mt-2 rounded-lg border border-neutral-200 bg-white p-6 text-center dark:border-neutral-800 dark:bg-neutral-900',
            !inDialog && 'animate-modal-in absolute left-0 right-0 z-30 origin-top shadow-xl',
          )}
        >
          <p className="text-sm text-neutral-500 dark:text-neutral-400">
            {loadingResources
              ? 'Searching servers…'
              : q.trim()
                ? `No results for “${q.trim()}”.`
                : 'Search pages, teams, servers, files, backups and schedules.'}
          </p>
        </div>
      )}
    </div>
  );
}

export default ConsoleSearch;
