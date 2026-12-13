import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { labelForPath } from '@/pages/home/pages';
import { useTenants } from '@/providers/TenantProvider';
import { useDataCache } from '@/providers/DataCacheProvider';

export interface RecentPage {
  path: string;
  label: string;
}

const STORAGE_KEY = 'ph_recent_pages';
const MAX_RECENT = 8;

const memoryStore: RecentPage[] = [];

function readStorage(): RecentPage[] {
  let stored: RecentPage[] = [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    if (Array.isArray(parsed)) {
      stored = parsed.filter((item): item is RecentPage => {
        if (typeof item !== 'object' || item === null) return false;
        const candidate = item as Record<string, unknown>;
        return typeof candidate.path === 'string' && typeof candidate.label === 'string';
      });
    }
  } catch {
    // ignore quota / privacy errors
  }
  const merged = [...stored, ...memoryStore];
  const seen = new Set<string>();
  const out: RecentPage[] = [];
  for (const item of merged) {
    if (!seen.has(item.path)) {
      seen.add(item.path);
      out.push(item);
    }
  }
  return out.slice(0, MAX_RECENT);
}

function writeStorage(items: RecentPage[]) {
  memoryStore.length = 0;
  memoryStore.push(...items.slice(0, MAX_RECENT));
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items.slice(0, MAX_RECENT)));
  } catch {
    // ignore quota / privacy errors
  }
}

interface RecentPagesContextValue {
  recent: RecentPage[];
  clearRecent: () => void;
}

const RecentPagesContext = createContext<RecentPagesContextValue | undefined>(undefined);

const SERVER_SUBS: Record<string, string> = {
  files: 'Files',
  backups: 'Backups',
  databases: 'Databases',
  network: 'Network',
  schedules: 'Schedules',
  settings: 'Settings',
  startup: 'Startup',
  resources: 'Resources',
  activity: 'Activity',
  snapshots: 'Snapshots',
};

function detailedLabel(pathname: string, serverNames: Record<string, string>): string {
  const m = pathname.match(/^\/server\/([^/]+)(?:\/([^/]+))?/);
  if (m) {
    const server = serverNames[m[1]] || 'Server';
    const sub = m[2];
    if (!sub) return server;
    return `${server} → ${SERVER_SUBS[sub] || 'Console'}`;
  }
  return labelForPath(pathname);
}

export function RecentPagesProvider({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  const { selectedTenantId } = useTenants();
  const { cache } = useDataCache();
  const [recent, setRecent] = useState<RecentPage[]>(readStorage);

  const serverNames = useMemo(() => {
    const map: Record<string, string> = {};
    if (selectedTenantId) {
      for (const s of cache.servers[selectedTenantId] || []) map[s.id] = s.name;
    }
    return map;
  }, [cache, selectedTenantId]);

  useEffect(() => {
    const pathname = location.pathname;
    if (!pathname || pathname === '/') return;
    const label = detailedLabel(pathname, serverNames);
    setRecent((prev) => {
      const next = [{ path: pathname, label }, ...prev.filter((p) => p.path !== pathname)].slice(0, MAX_RECENT);
      writeStorage(next);
      return next;
    });
  }, [location, serverNames]);

  const clearRecent = useCallback(() => {
    setRecent([]);
    writeStorage([]);
  }, []);

  const value = useMemo(() => ({ recent, clearRecent }), [recent, clearRecent]);

  return <RecentPagesContext.Provider value={value}>{children}</RecentPagesContext.Provider>;
}

export function useRecentPages() {
  const ctx = useContext(RecentPagesContext);
  if (!ctx) throw new Error('useRecentPages must be used within RecentPagesProvider');
  return ctx;
}
