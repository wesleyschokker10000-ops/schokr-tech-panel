import { PageSkeleton } from '@/components/ui/Skeleton';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/providers/AuthProvider';
import { useTenants } from '@/providers/TenantProvider';
import { useDataCache } from '@/providers/DataCacheProvider';
import { useApi } from '@/api/client';
import type { ServerSummary } from '@/api/client';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { useAlert } from '@/components/ui/Alert';
import {
  ArrowLeftIcon,
  ArrowPathIcon,
  ArrowUpIcon,
  DocumentPlusIcon,
  FolderPlusIcon,
  ClipboardDocumentCheckIcon,
} from '@heroicons/react/24/outline';
import { cn } from '@/utils/cn';
import FileUploadModal from '@/components/FileUploadModal';
import FileDownloadModal from '@/components/FileDownloadModal';
import type { FileEntry, SearchItem } from './files/types';
import {
  MAX_EDITOR_FILE_BYTES,
  joinPath,
  normaliseDirectory,
  normaliseFilePath,
  getParentPath,
  getNameFromPath,
  withCopySuffix,
  getDuplicateSiblingPath,
} from './files/utils';
import { useFileSelection, useClipboard, useHoverPrefetch, usePrefetchTwoDeep } from './files/hooks';
import { FilesTable } from './files/FilesTable';
import { SearchResultsPanel } from './files/SearchResultsPanel';
import { MassActionsBar } from './files/MassActionsBar';
import { RowActionsMenu } from './files/RowActionsMenu';
import { FileModals } from './files/FileModals';
import { InternalDragChip, IndexingNotification, ClipboardPanel, OperationBanner } from './files/overlays';
import { ServerPageCrumb } from './ServerPageCrumb';

export function FilesPage() {
  const { serverId } = useParams<{ serverId: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { token } = useAuth();
  const getToken = useCallback(() => token, [token]);
  const api = useApi(getToken);
  const { selectedTenantId } = useTenants();
  const { cache } = useDataCache();
  const cachedServers = selectedTenantId ? cache.servers[selectedTenantId] : undefined;
  const { notify } = useAlert();

  const [server, setServer] = useState<ServerSummary | null>(null);
  const [loadingServer, setLoadingServer] = useState(true);
  const [serverError, setServerError] = useState<string | null>(null);

  const [directory, setDirectory] = useState<string>('/');
  const [entries, setEntries] = useState<FileEntry[]>([]);
  const [loadingFiles, setLoadingFiles] = useState(true);
  const [filesError, setFilesError] = useState<string | null>(null);

  // Prefetch state (two levels deep)
  const [prefetchMap, setPrefetchMap] = useState<Record<string, FileEntry[]>>({});
  const prefetchRunRef = React.useRef(0);
  const [indexingState, setIndexingState] = useState<{
    open: boolean;
    total: number;
    completed: number;
    current: string;
  }>({
    open: false,
    total: 0,
    completed: 0,
    current: '',
  });
  const hoverTimersRef = React.useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const inFlightHoverRef = React.useRef<Set<string>>(new Set());
  const hoverTsRef = React.useRef<number[]>([]);

  const [createFolderOpen, setCreateFolderOpen] = useState(false);
  const [folderName, setFolderName] = useState('');
  const [creatingFolder, setCreatingFolder] = useState(false);

  const [createFileOpen, setCreateFileOpen] = useState(false);
  const [fileName, setFileName] = useState('');
  const [creatingFile, setCreatingFile] = useState(false);

  const [renameState, setRenameState] = useState<{ path: string; entry: FileEntry } | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [renaming, setRenaming] = useState(false);

  const [deleteState, setDeleteState] = useState<{ path: string; entry: FileEntry } | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Upload modal and drag-and-drop
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadInitialFiles, setUploadInitialFiles] = useState<File[] | undefined>(undefined);
  const filePickerRef = React.useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const dragDepthRef = React.useRef(0);
  const [dropTargetPath, setDropTargetPath] = useState<string | null>(null);
  const [internalDrag, setInternalDrag] = useState(false);
  const [internalDragCount, setInternalDragCount] = useState(0);
  const [internalDragPos, setInternalDragPos] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [downloadState, setDownloadState] = useState<{ open: boolean; path: string } | null>(null);
  const [renameMode, setRenameMode] = useState<'rename' | 'move'>('rename');
  // Long running operations state
  const [compressingSelected, setCompressingSelected] = useState(false);
  const [opBusy, setOpBusy] = useState<{ active: boolean; label: string }>({ active: false, label: '' });

  // Track cursor while internally dragging items
  useEffect(() => {
    if (!internalDrag) return;
    const handleDragOver = (e: DragEvent) => {
      setInternalDragPos({ x: e.clientX, y: e.clientY });
    };
    const end = () => {
      setInternalDrag(false);
      setDropTargetPath(null);
    };
    window.addEventListener('dragover', handleDragOver);
    window.addEventListener('drop', end, { once: true });
    window.addEventListener('dragend', end, { once: true });
    return () => {
      window.removeEventListener('dragover', handleDragOver);
      window.removeEventListener('drop', end);
      window.removeEventListener('dragend', end);
    };
  }, [internalDrag]);

  // Editor navigation
  const navigateToEditor = useCallback(
    (path: string) => {
      void navigate(`/server/${serverId}/files/edit?path=${encodeURIComponent(path)}`);
    },
    [navigate, serverId],
  );

  // Selection state for mass actions
  const { selectedPaths, setSelectedPaths, isAllSelected, clearSelection, toggleSelectAll, toggleSelectPath } =
    useFileSelection(entries, directory);

  // Copy clipboard state
  const {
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
  } = useClipboard(selectedPaths, entries, directory, clearSelection, notify);

  // handlePasteClipboard is defined later to avoid TDZ with loadFiles

  const breadcrumbs = useMemo(() => {
    const parts = normaliseDirectory(directory).split('/').filter(Boolean);
    const crumbs = [{ label: 'root', path: '/' }];
    let current = '';
    for (const part of parts) {
      current = joinPath(current || '/', part);
      crumbs.push({ label: part, path: current });
    }
    return crumbs;
  }, [directory]);

  const sortedEntries = useMemo(() => {
    return [...entries].toSorted((a, b) => {
      if (a.isFile === b.isFile) {
        return a.name.localeCompare(b.name);
      }
      return a.isFile ? 1 : -1;
    });
  }, [entries]);

  // Search across indexed folders (current directory + prefetched)
  const [searchQuery, setSearchQuery] = useState('');
  const filteredSearchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const results: SearchItem[] = [];
    // Depth 0: current directory
    for (const item of entries) {
      results.push({
        fullPath: normaliseFilePath(joinPath(directory, item.name)),
        name: item.name,
        isFile: item.isFile,
        depth: 0,
      });
    }
    // Depth 1 and 2 from prefetchMap
    const pushDir = (dirPath: string, depth: number) => {
      const items = prefetchMap[dirPath];
      if (!items) return;
      for (const item of items) {
        results.push({
          fullPath: normaliseFilePath(joinPath(dirPath, item.name)),
          name: item.name,
          isFile: item.isFile,
          depth,
        });
        if (!item.isFile && depth < 2) {
          const child = normaliseDirectory(joinPath(dirPath, item.name));
          pushDir(child, depth + 1);
        }
      }
    };
    pushDir(directory, 1);
    // Filter and de-duplicate by fullPath
    const seen = new Set<string>();
    const filtered = results.filter((r) => {
      if (seen.has(r.fullPath)) return false;
      const hay = `${r.name} ${r.fullPath}`.toLowerCase();
      const ok = hay.includes(q);
      if (ok) seen.add(r.fullPath);
      return ok;
    });
    // Sort: files after folders, then by path
    return filtered.toSorted((a, b) => {
      if (a.isFile === b.isFile) return a.fullPath.localeCompare(b.fullPath);
      return a.isFile ? 1 : -1;
    });
  }, [searchQuery, entries, directory, prefetchMap]);

  const loadServer = useCallback(async () => {
    if (!selectedTenantId || !serverId) return;

    try {
      setLoadingServer(true);
      setServerError(null);
      const servers = cachedServers || (await api.servers.list(selectedTenantId)).items;
      const found = servers.find((item) => item.id === serverId);
      if (!found) {
        setServerError('Server not found');
        return;
      }
      setServer(found);
    } catch (error) {
      setServerError((error as Error)?.message || 'Failed to load server');
    } finally {
      setLoadingServer(false);
    }
  }, [api, selectedTenantId, serverId, cachedServers]);

  // Hover prefetch (one level)
  const { scheduleHoverPrefetch } = useHoverPrefetch(
    api,
    selectedTenantId,
    serverId,
    prefetchMap,
    setPrefetchMap,
    hoverTimersRef,
    inFlightHoverRef,
    hoverTsRef,
  );

  // Prefetch two levels deep for directories under the given directory
  const startPrefetchTwoDeep = usePrefetchTwoDeep(
    api,
    selectedTenantId,
    serverId,
    prefetchRunRef,
    setPrefetchMap,
    setIndexingState,
  );

  const prefetchMapRef = React.useRef(prefetchMap);
  useEffect(() => {
    prefetchMapRef.current = prefetchMap;
  }, [prefetchMap]);

  const loadSeqRef = React.useRef(0);

  const loadFiles = useCallback(
    async (targetDirectory: string, opts?: { silent?: boolean; showIndexing?: boolean }) => {
      if (!selectedTenantId || !serverId) return;
      const pathToLoad = normaliseDirectory(targetDirectory);
      const cached = prefetchMapRef.current[pathToLoad];
      const seq = ++loadSeqRef.current;

      try {
        if (!(opts?.silent && cached)) {
          setLoadingFiles(true);
        } else {
          setDirectory(pathToLoad);
          setEntries(cached);
        }
        setFilesError(null);
        const res = await api.servers.filesList(selectedTenantId, serverId, pathToLoad);
        if (seq !== loadSeqRef.current) return;
        setDirectory(normaliseDirectory(res.directory || pathToLoad));
        const items = Array.isArray(res.items) ? res.items : [];
        setEntries(items);
        setPrefetchMap((prev) => ({ ...prev, [pathToLoad]: items }));
        // Clear selection on directory change/load
        setSelectedPaths(new Set());
        if (Array.isArray(res.items)) {
          startPrefetchTwoDeep(normaliseDirectory(res.directory || pathToLoad), res.items, opts?.showIndexing === true);
        }
      } catch (error) {
        if (seq !== loadSeqRef.current) return;
        const message = (error as Error)?.message || 'Failed to load files';
        setFilesError(message);
        notify({ type: 'error', title: 'Files', description: message });
      } finally {
        if (seq === loadSeqRef.current) {
          setLoadingFiles(false);
        }
      }
    },
    [api, selectedTenantId, serverId, notify, setSelectedPaths, startPrefetchTwoDeep],
  );

  // Mass delete modal
  const [massDeleteOpen, setMassDeleteOpen] = useState(false);
  const [massDeleting, setMassDeleting] = useState(false);
  const handleMassDelete = useCallback(async () => {
    if (!selectedTenantId || !serverId) return;
    const paths = Array.from(selectedPaths);
    if (paths.length === 0) return;
    setMassDeleting(true);
    try {
      await api.servers.deleteFiles(selectedTenantId, serverId, paths);
      notify({ type: 'success', title: 'Deleted successfully' });
      clearSelection();
      setMassDeleteOpen(false);
      void loadFiles(directory, { silent: true });
    } catch (error) {
      const message = (error as Error)?.message || 'Failed to delete';
      notify({ type: 'error', title: 'Delete', description: message });
    } finally {
      setMassDeleting(false);
    }
  }, [api, selectedTenantId, serverId, selectedPaths, notify, clearSelection, loadFiles, directory]);

  // Row actions menu state
  const [openMenuPath, setOpenMenuPath] = useState<string | null>(null);
  const [menuPosition, setMenuPosition] = useState<{ left: number; top: number } | null>(null);
  const [menuEntry, setMenuEntry] = useState<FileEntry | null>(null);

  const openDirectory = useCallback(
    (entry: FileEntry) => {
      const next = normaliseDirectory(joinPath(directory, entry.name));
      const hasCached = !!prefetchMap[next];
      void loadFiles(next, { silent: hasCached, showIndexing: false });
    },
    [directory, loadFiles, prefetchMap],
  );

  const openEditor = useCallback(
    (entry: FileEntry) => {
      if (!entry.isFile) return;
      const path = normaliseFilePath(joinPath(directory, entry.name));
      if (Number.isFinite(entry.size) && entry.size > MAX_EDITOR_FILE_BYTES) {
        notify({ type: 'error', title: 'Cannot edit', description: 'This file is too large to edit in the browser.' });
        return;
      }
      navigateToEditor(path);
    },
    [directory, navigateToEditor, notify],
  );

  useEffect(() => {
    void loadServer();
  }, [loadServer]);

  const requestedDirectory = normaliseDirectory(searchParams.get('path') || '/');
  useEffect(() => {
    if (!server) return;
    void loadFiles(requestedDirectory, { showIndexing: true });
  }, [server, loadFiles, requestedDirectory]);

  // Move and duplicate helpers (after loadFiles is defined to avoid TDZ)
  const performMove = useCallback(
    async (paths: string[], destinationDir: string) => {
      if (!selectedTenantId || !serverId) return;
      if (paths.length === 0) return;
      for (const fromPath of paths) {
        const baseName = getNameFromPath(fromPath);
        const toPath = normaliseFilePath(joinPath(destinationDir, baseName));
        if (toPath === fromPath) continue;
        try {
          await api.servers.renamePath(selectedTenantId, serverId, fromPath, toPath);
        } catch (e) {
          notify({ type: 'error', title: 'Move failed', description: (e as Error)?.message || 'Unable to move item' });
          return;
        }
      }
      notify({ type: 'success', title: 'Moved successfully' });
      void loadFiles(directory, { silent: true });
    },
    [api.servers, selectedTenantId, serverId, notify, loadFiles, directory],
  );

  const handleDuplicate = useCallback(
    async (path: string) => {
      if (!selectedTenantId || !serverId) return;
      try {
        await api.servers.duplicatePath(selectedTenantId, serverId, path);
        notify({ type: 'success', title: 'Duplicated successfully' });
        void loadFiles(directory, { silent: true });
      } catch (e) {
        notify({
          type: 'error',
          title: 'Duplicate failed',
          description: (e as Error)?.message || 'Unable to duplicate',
        });
      }
    },
    [api.servers, selectedTenantId, serverId, notify, loadFiles, directory],
  );

  // Paste clipboard (placed after loadFiles to avoid TDZ in deps)
  const handlePasteClipboard = useCallback(async () => {
    if (!selectedTenantId || !serverId) return;
    if (clipboardPaths.length === 0) return;
    setPasting(true);
    setPasteProgress({ total: clipboardPaths.length, done: 0 });
    try {
      // Preload destination directory entries to avoid overwrite
      let destEntries: FileEntry[] = [];
      try {
        const res = await api.servers.filesList(selectedTenantId, serverId, directory);
        destEntries = Array.isArray(res.items) ? res.items : [];
      } catch {
        // ignore listing error; we'll try anyway
      }
      const existingNames = new Set(destEntries.map((e) => e.name));
      let completed = 0;

      for (const sourcePath of clipboardPaths) {
        const originalName = getNameFromPath(sourcePath);
        try {
          // 1) Duplicate at source location (creates "<originalName> copy")
          await api.servers.duplicatePath(selectedTenantId, serverId, sourcePath);
          // 2) Determine temp duplicate path and final destination path (resolve conflicts)
          const tempPath = getDuplicateSiblingPath(sourcePath);
          let attempt = 1;
          let finalName = withCopySuffix(originalName, attempt); // try original name first
          while (existingNames.has(finalName) && attempt < 100) {
            attempt += 1;
            finalName = withCopySuffix(originalName, attempt);
          }
          const destPath = normaliseFilePath(joinPath(directory, finalName));
          // 3) Rename duplicated copy into destination directory with resolved name
          await api.servers.renamePath(selectedTenantId, serverId, tempPath, destPath);
          existingNames.add(finalName);
        } catch (e) {
          notify({
            type: 'error',
            title: 'Paste failed',
            description: (e as Error)?.message || `Failed to paste ${originalName}`,
          });
          // Continue with next item
        } finally {
          completed += 1;
          setPasteProgress({ total: clipboardPaths.length, done: completed });
        }
      }
      clearClipboard();
      setClipboardOpen(false);
      notify({ type: 'success', title: 'Paste complete' });
      void loadFiles(directory, { silent: true });
    } finally {
      setPasting(false);
    }
  }, [
    api.servers,
    selectedTenantId,
    serverId,
    clipboardPaths,
    directory,
    loadFiles,
    notify,
    setPasting,
    setPasteProgress,
    setClipboardOpen,
    clearClipboard,
  ]);

  const handleBreadcrumbClick = (path: string) => {
    const hasCached = !!prefetchMap[path];
    void loadFiles(path, { silent: hasCached, showIndexing: false });
  };

  const handleRefresh = () => {
    void loadFiles(directory, { showIndexing: false });
  };

  const handleGoUp = () => {
    if (directory === '/' || !directory) return;
    const trimmed = directory.replace(/\/$/, '');
    const parts = trimmed.split('/').filter(Boolean);
    parts.pop();
    const next = parts.length === 0 ? '/' : `/${parts.join('/')}`;
    const hasCached = !!prefetchMap[next];
    void loadFiles(next, { silent: hasCached, showIndexing: false });
  };

  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTenantId || !serverId || !folderName.trim()) return;
    const currentDir = directory;
    setCreatingFolder(true);
    try {
      await api.servers.createDirectory(selectedTenantId, serverId, currentDir, folderName.trim());
      notify({ type: 'success', title: 'Folder created' });
      setCreateFolderOpen(false);
      setFolderName('');
      void loadFiles(currentDir, { silent: true });
    } catch (error) {
      const message = (error as Error)?.message || 'Failed to create folder';
      notify({ type: 'error', title: 'Create folder', description: message });
    } finally {
      setCreatingFolder(false);
    }
  };

  const handleCreateFile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTenantId || !serverId || !fileName.trim()) return;
    const currentDir = directory;
    const filePath = normaliseFilePath(joinPath(currentDir, fileName.trim()));
    setCreatingFile(true);
    try {
      await api.servers.writeFile(selectedTenantId, serverId, filePath, '');
      notify({ type: 'success', title: 'File created' });
      setCreateFileOpen(false);
      setFileName('');
      // Redirect to editor for the new file
      navigateToEditor(filePath);
    } catch (error) {
      const message = (error as Error)?.message || 'Failed to save file';
      notify({ type: 'error', title: 'Create file', description: message });
    } finally {
      setCreatingFile(false);
    }
  };

  const handleRename = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renameState || !selectedTenantId || !serverId || !renameValue.trim()) return;
    const currentDir = directory;
    let nextPath: string;
    const input = renameValue.trim();
    // If input looks like a path (contains slash) or in move mode, treat as absolute path
    if (renameMode === 'move' || input.startsWith('/') || input.includes('/')) {
      nextPath = normaliseFilePath(input);
    } else {
      const parent = getParentPath(renameState.path);
      nextPath = normaliseFilePath(parent === '/' ? `/${input}` : `${parent}/${input}`);
    }
    setRenaming(true);
    try {
      await api.servers.renamePath(selectedTenantId, serverId, renameState.path, nextPath);
      notify({ type: 'success', title: 'Renamed successfully' });
      setRenameState(null);
      setRenameValue('');
      setRenameMode('rename');
      void loadFiles(currentDir, { silent: true });
    } catch (error) {
      const message = (error as Error)?.message || 'Failed to rename';
      notify({ type: 'error', title: 'Rename', description: message });
    } finally {
      setRenaming(false);
    }
  };

  const handleDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deleteState || !selectedTenantId || !serverId) return;
    const currentDir = directory;
    setDeleting(true);
    try {
      await api.servers.deleteFiles(selectedTenantId, serverId, [deleteState.path]);
      notify({ type: 'success', title: 'Deleted successfully' });
      setDeleteState(null);
      void loadFiles(currentDir, { silent: true });
    } catch (error) {
      const message = (error as Error)?.message || 'Failed to delete';
      notify({ type: 'error', title: 'Delete', description: message });
    } finally {
      setDeleting(false);
    }
  };

  // Inline editor removed – editor now lives on a dedicated route

  if (loadingServer) {
    return <PageSkeleton title="Files" layout="table" />;
  }

  if (serverError || !server) {
    return (
      <div className="max-w-xl mx-auto text-center space-y-4">
        <p className="text-sm text-neutral-600 dark:text-neutral-300">{serverError || 'Server unavailable'}</p>
        <Button variant="ghost" onClick={() => navigate('/servers')}>
          <ArrowLeftIcon className="h-4 w-4 mr-1" />
          Back to servers
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <ServerPageCrumb
        group="server"
        section={
          <button
            type="button"
            className={cn(
              'hover:underline decoration-dotted',
              directory === '/' && 'font-semibold text-neutral-900 dark:text-neutral-100',
            )}
            onClick={() => handleBreadcrumbClick('/')}
          >
            Files
          </button>
        }
        trailing={breadcrumbs
          .filter((c) => c.path !== '/')
          .map((crumb) => (
            <React.Fragment key={crumb.path}>
              <span className="text-neutral-400">/</span>
              <button
                type="button"
                className={cn(
                  'px-2.5 hover:underline decoration-dotted',
                  crumb.path === directory
                    ? 'font-semibold text-neutral-900 dark:text-neutral-100'
                    : 'text-neutral-700 dark:text-neutral-300',
                )}
                onClick={() => handleBreadcrumbClick(crumb.path)}
              >
                {crumb.label}
              </button>
            </React.Fragment>
          ))}
        actions={
          <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
            <Button variant="ghost" size="md" onClick={handleGoUp} disabled={directory === '/' || loadingFiles}>
              <ArrowUpIcon className="h-4 w-4" />
            </Button>
            <Button variant="ghost" size="md" onClick={handleRefresh} disabled={loadingFiles}>
              <ArrowPathIcon className={cn('h-4 w-4', loadingFiles && 'animate-spin')} />
            </Button>
          </div>
        }
      />
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-neutral-900 dark:text-neutral-100">Files</h1>
          <p className="text-sm text-neutral-600 dark:text-neutral-400">Manage, download and edit your files.</p>
        </div>
        <div className="flex items-center gap-2 w-full sm:w-auto">
          {/* File search (inline results) */}
          <div className="relative w-full sm:w-72">
            <Input
              variant="slim"
              placeholder="Search files…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
          <Button
            size="md"
            variant="ghost"
            className="shadow-xs border-gray-200 dark:border-gray-800 w-full sm:w-auto"
            onClick={() => {
              setCreateFolderOpen(true);
              setFolderName('');
            }}
          >
            <FolderPlusIcon className="h-5 w-5 mr-1.5" />
            New folder
          </Button>
          <Button
            size="md"
            className="w-full sm:w-auto"
            onClick={() => {
              setCreateFileOpen(true);
              setFileName('');
            }}
          >
            <DocumentPlusIcon className="h-5 w-5 mr-1.5" />
            New file
          </Button>
          <input
            ref={filePickerRef}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => {
              const files = Array.from(e.target.files || []);
              if (files.length > 0) {
                setUploadInitialFiles(files);
                setUploadOpen(true);
              }
              if (filePickerRef.current) filePickerRef.current.value = '';
            }}
          />
          <Button size="md" className="w-full sm:w-auto" onClick={() => filePickerRef.current?.click()}>
            <ArrowUpIcon className="h-5 w-5 mr-1.5" />
            Upload
          </Button>
          {clipboardPaths.length > 0 ? (
            <Button size="md" className="w-full sm:w-auto" onClick={handlePasteClipboard} disabled={pasting}>
              <ClipboardDocumentCheckIcon className="h-5 w-5 mr-1.5" />
              {pasting ? `Pasting ${pasteProgress.done}/${pasteProgress.total}` : 'Paste here'}
            </Button>
          ) : null}
        </div>
      </div>

      {/* Floating mass actions bar (portal) */}
      <MassActionsBar
        selectedPaths={selectedPaths}
        handleCopySelected={handleCopySelected}
        compressingSelected={compressingSelected}
        setCompressingSelected={setCompressingSelected}
        setOpBusy={setOpBusy}
        api={api}
        selectedTenantId={selectedTenantId}
        serverId={serverId}
        notify={notify}
        clearSelection={clearSelection}
        loadFiles={loadFiles}
        directory={directory}
        setMassDeleteOpen={setMassDeleteOpen}
      />

      {/* Directory table (compact, like Servers list) with drag & drop, or inline search results */}
      <div
        className="relative isolate overflow-hidden rounded-lg border border-neutral-200 bg-neutral-100 p-0.5 dark:border-neutral-800 dark:bg-neutral-900/40"
        onDragOver={(e) => {
          const types = new Set(Array.from(e.dataTransfer?.types || []));
          const isFiles = types.has('Files');
          const isInternal = types.has('application/json');
          if (isFiles && !isInternal) {
            e.preventDefault();
            e.stopPropagation();
            if (!isDragging) setIsDragging(true);
          }
        }}
        onDragEnter={(e) => {
          const types = new Set(Array.from(e.dataTransfer?.types || []));
          const isFiles = types.has('Files');
          const isInternal = types.has('application/json');
          if (isFiles && !isInternal) {
            e.preventDefault();
            e.stopPropagation();
            dragDepthRef.current += 1;
            setIsDragging(true);
          }
        }}
        onDragLeave={(e) => {
          const types = new Set(Array.from(e.dataTransfer?.types || []));
          const isFiles = types.has('Files');
          const isInternal = types.has('application/json');
          if (isFiles && !isInternal) {
            e.preventDefault();
            e.stopPropagation();
            dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
            if (dragDepthRef.current === 0) setIsDragging(false);
          }
        }}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          dragDepthRef.current = 0;
          setIsDragging(false);
          const items = Array.from(e.dataTransfer?.files || []);
          if (items.length > 0) {
            setUploadInitialFiles(items);
            setUploadOpen(true);
          }
        }}
      >
        {isDragging ? (
          <div className="absolute inset-0 z-10 rounded-lg border-2 border-dashed border-white/60 bg-white/5 grid place-items-center pointer-events-none">
            <div className="rounded-md border border-neutral-200 bg-white/95 px-4 py-2 text-sm font-medium text-neutral-900 shadow-lg dark:border-neutral-700 dark:bg-neutral-900/95 dark:text-neutral-100">
              Drop files to upload to {directory || '/'}
            </div>
          </div>
        ) : null}
        {searchQuery.trim() ? (
          <SearchResultsPanel
            searchQuery={searchQuery}
            setSearchQuery={setSearchQuery}
            filteredSearchResults={filteredSearchResults}
            navigateToEditor={navigateToEditor}
            loadFiles={loadFiles}
          />
        ) : (
          <FilesTable
            loadingFiles={loadingFiles}
            sortedEntries={sortedEntries}
            directory={directory}
            selectedPaths={selectedPaths}
            isAllSelected={isAllSelected}
            toggleSelectAll={toggleSelectAll}
            toggleSelectPath={toggleSelectPath}
            dropTargetPath={dropTargetPath}
            setDropTargetPath={setDropTargetPath}
            internalDrag={internalDrag}
            setInternalDrag={setInternalDrag}
            setInternalDragCount={setInternalDragCount}
            setInternalDragPos={setInternalDragPos}
            scheduleHoverPrefetch={scheduleHoverPrefetch}
            performMove={performMove}
            openEditor={openEditor}
            openDirectory={openDirectory}
            setMenuPosition={setMenuPosition}
            setMenuEntry={setMenuEntry}
            setOpenMenuPath={setOpenMenuPath}
          />
        )}
        {filesError ? <div className="mt-2 text-xs text-red-500">{filesError}</div> : null}
      </div>

      {/* Floating internal drag chip */}
      <InternalDragChip
        internalDrag={internalDrag}
        internalDragPos={internalDragPos}
        internalDragCount={internalDragCount}
      />
      {/* Indexing notification (bottom-right) */}
      <IndexingNotification indexingState={indexingState} />

      {/* Clipboard (bottom-right) */}
      <ClipboardPanel
        clipboardPaths={clipboardPaths}
        pasting={pasting}
        pasteProgress={pasteProgress}
        handlePasteClipboard={handlePasteClipboard}
        clearClipboard={clearClipboard}
        removeFromClipboard={removeFromClipboard}
      />

      {/* Operation banner (bottom-right) */}
      <OperationBanner opBusy={opBusy} />

      {/* Row actions menu (portal) */}
      <RowActionsMenu
        openMenuPath={openMenuPath}
        menuPosition={menuPosition}
        menuEntry={menuEntry}
        setOpenMenuPath={setOpenMenuPath}
        setMenuEntry={setMenuEntry}
        openEditor={openEditor}
        setDownloadState={setDownloadState}
        handleCopySingle={handleCopySingle}
        handleDuplicate={handleDuplicate}
        setRenameMode={setRenameMode}
        setRenameState={setRenameState}
        setRenameValue={setRenameValue}
        setDeleteState={setDeleteState}
        setOpBusy={setOpBusy}
        api={api}
        selectedTenantId={selectedTenantId}
        serverId={serverId}
        directory={directory}
        notify={notify}
        loadFiles={loadFiles}
      />

      <FileModals
        createFolderOpen={createFolderOpen}
        setCreateFolderOpen={setCreateFolderOpen}
        creatingFolder={creatingFolder}
        folderName={folderName}
        setFolderName={setFolderName}
        handleCreateFolder={handleCreateFolder}
        createFileOpen={createFileOpen}
        setCreateFileOpen={setCreateFileOpen}
        creatingFile={creatingFile}
        fileName={fileName}
        setFileName={setFileName}
        handleCreateFile={handleCreateFile}
        renameState={renameState}
        setRenameState={setRenameState}
        renaming={renaming}
        renameMode={renameMode}
        renameValue={renameValue}
        setRenameValue={setRenameValue}
        handleRename={handleRename}
        deleteState={deleteState}
        setDeleteState={setDeleteState}
        deleting={deleting}
        handleDelete={handleDelete}
        massDeleteOpen={massDeleteOpen}
        setMassDeleteOpen={setMassDeleteOpen}
        massDeleting={massDeleting}
        handleMassDelete={handleMassDelete}
        selectedPaths={selectedPaths}
        copyWarn={copyWarn}
        setCopyWarn={setCopyWarn}
      />

      {/* Editor moved to a dedicated route */}
      <FileUploadModal
        open={uploadOpen}
        onClose={() => {
          setUploadOpen(false);
          setUploadInitialFiles(undefined);
        }}
        serverId={serverId!}
        directory={directory}
        initialFiles={uploadInitialFiles}
        onAllComplete={() => {
          notify({ type: 'success', title: 'Upload', description: 'All uploads completed' });
          setUploadOpen(false);
          setUploadInitialFiles(undefined);
          void loadFiles(directory, { silent: true });
        }}
      />
      <FileDownloadModal
        open={!!downloadState?.open}
        onClose={() => setDownloadState(null)}
        serverId={serverId!}
        filePath={downloadState?.path || ''}
      />
    </div>
  );
}

export default FilesPage;
