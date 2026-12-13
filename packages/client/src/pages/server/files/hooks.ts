import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { Api, FileEntry, NotifyFn } from './types';
import {
  HOVER_PREFETCH_DEBOUNCE_MS,
  HOVER_PREFETCH_MAX_INFLIGHT,
  HOVER_PREFETCH_RATE_LIMIT,
  HOVER_PREFETCH_RATE_WINDOW_MS,
  PREFETCH_CONCURRENCY,
  joinPath,
  normaliseDirectory,
  normaliseFilePath,
} from './utils';

// Keep speculative file requests behind the directory the user actually opens.
const PREFETCH_MAX_DIRS = 8;

export function useFileSelection(entries: FileEntry[], directory: string) {
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set());
  const allRowPaths = useMemo(() => {
    return entries.map((e) => normaliseFilePath(joinPath(directory, e.name)));
  }, [entries, directory]);
  const isAllSelected = useMemo(() => {
    return allRowPaths.length > 0 && allRowPaths.every((p) => selectedPaths.has(p));
  }, [allRowPaths, selectedPaths]);

  const clearSelection = useCallback(() => setSelectedPaths(new Set()), []);
  const toggleSelectAll = useCallback(() => {
    setSelectedPaths((prev) => {
      if (allRowPaths.length === 0) return new Set();
      if (prev.size === 0 || !allRowPaths.every((p) => prev.has(p))) {
        return new Set(allRowPaths);
      }
      return new Set();
    });
  }, [allRowPaths]);
  const toggleSelectPath = useCallback((path: string) => {
    setSelectedPaths((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }, []);
  return { selectedPaths, setSelectedPaths, isAllSelected, clearSelection, toggleSelectAll, toggleSelectPath };
}

export function useClipboard(
  selectedPaths: Set<string>,
  entries: FileEntry[],
  directory: string,
  clearSelection: () => void,
  notify: NotifyFn,
) {
  const [clipboardPaths, setClipboardPaths] = useState<string[]>([]);
  const [, setClipboardOpen] = useState<boolean>(false);
  const [pasting, setPasting] = useState<boolean>(false);
  const [pasteProgress, setPasteProgress] = useState<{ total: number; done: number }>({ total: 0, done: 0 });
  const [copyWarn, setCopyWarn] = useState<{ open: boolean; folders: number; files: number }>({
    open: false,
    folders: 0,
    files: 0,
  });

  const addToClipboard = useCallback(
    (paths: string[]) => {
      if (paths.length === 0) return;
      setClipboardPaths((prev) => {
        const set = new Set(prev);
        for (const p of paths) set.add(normaliseFilePath(p));
        return Array.from(set);
      });
      setClipboardOpen(true);
      notify({
        type: 'success',
        title: 'Copied to clipboard',
        description: `${paths.length} item${paths.length === 1 ? '' : 's'} added`,
      });
    },
    [notify],
  );

  const removeFromClipboard = useCallback((path: string) => {
    setClipboardPaths((prev) => prev.filter((p) => p !== path));
  }, []);

  const clearClipboard = useCallback(() => {
    setClipboardPaths([]);
  }, []);

  const handleCopySelected = useCallback(() => {
    const paths = Array.from(selectedPaths);
    if (paths.length === 0) return;
    // Only allow files to be copied; warn if folders are present
    const filePaths: string[] = [];
    let folderCount = 0;
    for (const p of paths) {
      // entry exists only for current directory
      const entry = entries.find((e) => normaliseFilePath(joinPath(directory, e.name)) === p);
      if (entry?.isFile) filePaths.push(p);
      else folderCount++;
    }
    if (filePaths.length > 0) addToClipboard(filePaths);
    if (folderCount > 0) {
      setCopyWarn({ open: true, folders: folderCount, files: filePaths.length });
    }
    clearSelection();
  }, [selectedPaths, entries, directory, addToClipboard, clearSelection]);

  const handleCopySingle = useCallback(
    (path: string) => {
      if (!path) return;
      addToClipboard([path]);
    },
    [addToClipboard],
  );
  return {
    clipboardPaths,
    setClipboardOpen,
    pasting,
    setPasting,
    pasteProgress,
    setPasteProgress,
    copyWarn,
    setCopyWarn,
    removeFromClipboard,
    clearClipboard,
    handleCopySelected,
    handleCopySingle,
  };
}

export function useHoverPrefetch(
  api: Api,
  selectedTenantId: string | null,
  serverId: string | undefined,
  prefetchMap: Record<string, FileEntry[]>,
  setPrefetchMap: React.Dispatch<React.SetStateAction<Record<string, FileEntry[]>>>,
  hoverTimersRef: React.MutableRefObject<Map<string, ReturnType<typeof setTimeout>>>,
  inFlightHoverRef: React.MutableRefObject<Set<string>>,
  hoverTsRef: React.MutableRefObject<number[]>,
) {
  const canHoverPrefetch = useCallback(() => {
    const now = Date.now();
    hoverTsRef.current = hoverTsRef.current.filter((t) => now - t <= HOVER_PREFETCH_RATE_WINDOW_MS);
    return (
      hoverTsRef.current.length < HOVER_PREFETCH_RATE_LIMIT &&
      inFlightHoverRef.current.size < HOVER_PREFETCH_MAX_INFLIGHT
    );
  }, [hoverTsRef, inFlightHoverRef]);

  const prefetchDirOneLevel = useCallback(
    async (path: string) => {
      if (!selectedTenantId || !serverId) return;
      try {
        const res = await api.servers.filesList(selectedTenantId, serverId, path);
        const items = Array.isArray(res.items) ? res.items : [];
        setPrefetchMap((prev) => (prev[path] ? prev : { ...prev, [path]: items }));
      } catch {}
    },
    [api, selectedTenantId, serverId, setPrefetchMap],
  );

  const scheduleHoverPrefetch = useCallback(
    (path: string) => {
      if (prefetchMap[path]) return;
      if (hoverTimersRef.current.has(path)) return;
      const runPrefetch = async () => {
        hoverTimersRef.current.delete(path);
        if (!canHoverPrefetch()) return;
        if (inFlightHoverRef.current.has(path)) return;
        inFlightHoverRef.current.add(path);
        try {
          await prefetchDirOneLevel(path);
        } finally {
          inFlightHoverRef.current.delete(path);
          hoverTsRef.current.push(Date.now());
        }
      };
      const timer = setTimeout(() => {
        void runPrefetch();
      }, HOVER_PREFETCH_DEBOUNCE_MS);
      hoverTimersRef.current.set(path, timer);
    },
    [prefetchMap, canHoverPrefetch, prefetchDirOneLevel, hoverTimersRef, inFlightHoverRef, hoverTsRef],
  );

  useEffect(() => {
    const timers = hoverTimersRef.current;
    return () => {
      timers.forEach((t) => clearTimeout(t));
      timers.clear();
    };
  }, [hoverTimersRef]);
  return { scheduleHoverPrefetch };
}

export function usePrefetchTwoDeep(
  api: Api,
  selectedTenantId: string | null,
  serverId: string | undefined,
  prefetchRunRef: React.MutableRefObject<number>,
  setPrefetchMap: React.Dispatch<React.SetStateAction<Record<string, FileEntry[]>>>,
  setIndexingState: React.Dispatch<
    React.SetStateAction<{ open: boolean; total: number; completed: number; current: string }>
  >,
) {
  const startPrefetchTwoDeep = useCallback(
    (baseDir: string, baseItems: FileEntry[], showNotification: boolean) => {
      if (!selectedTenantId || !serverId) return;
      const runId = ++prefetchRunRef.current;
      const dirQueue: Array<{ path: string; depth: number }> = [];
      for (const item of baseItems) {
        if (!item.isFile) {
          if (dirQueue.length >= PREFETCH_MAX_DIRS) break;
          const dirPath = normaliseDirectory(joinPath(baseDir, item.name));
          dirQueue.push({ path: dirPath, depth: 1 });
        }
      }
      if (dirQueue.length === 0) {
        // Nothing to prefetch
        if (showNotification)
          setIndexingState((prev) => ({ ...prev, open: false, total: 0, completed: 0, current: '' }));
        return;
      }
      if (showNotification)
        setIndexingState({ open: true, total: dirQueue.length, completed: 0, current: dirQueue[0]?.path || '' });

      let completed = 0;
      let total = dirQueue.length;

      const processDir = async (task: { path: string; depth: number }) => {
        try {
          const res = await api.servers.filesList(selectedTenantId, serverId, task.path);
          if (prefetchRunRef.current !== runId) return;
          const items = Array.isArray(res.items) ? res.items : [];
          setPrefetchMap((prev) => {
            if (prev[task.path]) return prev;
            return { ...prev, [task.path]: items };
          });
          // Enqueue next depth if depth < 2
          if (task.depth < 2) {
            for (const item of items) {
              if (!item.isFile) {
                if (total >= PREFETCH_MAX_DIRS) break;
                const nextPath = normaliseDirectory(joinPath(task.path, item.name));
                dirQueue.push({ path: nextPath, depth: task.depth + 1 });
                total += 1;
              }
            }
            // Reflect new total as tasks are discovered
            if (showNotification)
              setIndexingState((prev) => (prefetchRunRef.current !== runId ? prev : { ...prev, total }));
          }
        } catch {
          // ignore prefetch errors
        } finally {
          completed += 1;
          if (showNotification) {
            setIndexingState((prev) => {
              if (prefetchRunRef.current !== runId) return prev;
              const nextCompleted = Math.min(completed, total);
              return { open: true, total, completed: nextCompleted, current: task.path };
            });
          }
        }
      };

      const workers: Promise<void>[] = [];
      for (let i = 0; i < PREFETCH_CONCURRENCY; i++) {
        workers.push(
          (async () => {
            while (prefetchRunRef.current === runId) {
              const next = dirQueue.shift();
              if (!next) break;
              await processDir(next);
            }
          })(),
        );
      }

      void Promise.all(workers).finally(() => {
        if (prefetchRunRef.current !== runId) return;
        // Smooth hide after brief delay
        setTimeout(() => {
          if (prefetchRunRef.current !== runId) return;
          if (showNotification) setIndexingState((prev) => ({ ...prev, open: false }));
        }, 200);
      });
    },
    [api, selectedTenantId, serverId, setPrefetchMap, setIndexingState, prefetchRunRef],
  );

  useEffect(() => {
    return () => {
      // oxlint-disable-next-line react-hooks/exhaustive-deps -- This is a cancellation counter, not a DOM ref to release.
      prefetchRunRef.current++;
    };
  }, [prefetchRunRef]);
  return startPrefetchTwoDeep;
}
