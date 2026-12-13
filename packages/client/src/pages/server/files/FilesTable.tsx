import { LoadingList } from '@/components/ui/Skeleton';
import { EmptyState } from '@/components/ui/EmptyState';
import React from 'react';
import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/Checkbox';
import { FolderIcon, EllipsisVerticalIcon } from '@heroicons/react/24/outline';
import { cn } from '@/utils/cn';
import type { FileEntry } from './types';
import {
  MAX_EDITOR_FILE_BYTES,
  formatBytes,
  getFileCategory,
  joinPath,
  normaliseDirectory,
  normaliseFilePath,
} from './utils';

export function FilesTable({
  loadingFiles,
  sortedEntries,
  directory,
  selectedPaths,
  isAllSelected,
  toggleSelectAll,
  toggleSelectPath,
  dropTargetPath,
  setDropTargetPath,
  internalDrag,
  setInternalDrag,
  setInternalDragCount,
  setInternalDragPos,
  scheduleHoverPrefetch,
  performMove,
  openEditor,
  openDirectory,
  setMenuPosition,
  setMenuEntry,
  setOpenMenuPath,
}: {
  loadingFiles: boolean;
  sortedEntries: FileEntry[];
  directory: string;
  selectedPaths: Set<string>;
  isAllSelected: boolean;
  toggleSelectAll: () => void;
  toggleSelectPath: (path: string) => void;
  dropTargetPath: string | null;
  setDropTargetPath: React.Dispatch<React.SetStateAction<string | null>>;
  internalDrag: boolean;
  setInternalDrag: React.Dispatch<React.SetStateAction<boolean>>;
  setInternalDragCount: React.Dispatch<React.SetStateAction<number>>;
  setInternalDragPos: React.Dispatch<React.SetStateAction<{ x: number; y: number }>>;
  scheduleHoverPrefetch: (path: string) => void;
  performMove: (paths: string[], destinationDir: string) => Promise<void>;
  openEditor: (entry: FileEntry) => void;
  openDirectory: (entry: FileEntry) => void;
  setMenuPosition: React.Dispatch<React.SetStateAction<{ left: number; top: number } | null>>;
  setMenuEntry: React.Dispatch<React.SetStateAction<FileEntry | null>>;
  setOpenMenuPath: React.Dispatch<React.SetStateAction<string | null>>;
}) {
  return (
    <>
      <div className="overflow-hidden">
        <table className="min-w-full table-fixed border-separate border-spacing-0">
          <colgroup>
            <col style={{ width: '55%' }} />
            <col style={{ width: '15%' }} />
            <col style={{ width: '20%' }} />
            <col style={{ width: '10%' }} />
          </colgroup>
          <thead className="bg-neutral-100 dark:bg-transparent table-fixed">
            <tr>
              <th className="pl-4 pr-6 py-2 text-left text-xs font-medium text-neutral-500 dark:text-neutral-400 tracking-tight w-[55%]">
                <div className="inline-flex items-center gap-2">
                  <Checkbox
                    className="-ml-1"
                    checked={isAllSelected}
                    onChange={toggleSelectAll}
                    aria-label="Select all"
                  />
                  Name
                </div>
              </th>
              <th className="pl-3 pr-6 py-2 text-left text-xs font-medium text-neutral-500 dark:text-neutral-400 tracking-tight">
                Size
              </th>
              <th className="pl-3 pr-6 py-2 text-left text-xs font-medium text-neutral-500 dark:text-neutral-400 tracking-tight">
                Modified
              </th>
              <th className="relative px-6 py-2">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
        </table>
      </div>
      <div className="mt-0.5 rounded-md border border-neutral-200 dark:border-neutral-800 overflow-hidden dark:bg-neutral-900">
        {loadingFiles ? (
          <LoadingList label="Loading files…" />
        ) : sortedEntries.length > 0 ? (
          <table className="min-w-full table-fixed border-separate border-spacing-0">
            <colgroup>
              <col style={{ width: '55%' }} />
              <col style={{ width: '15%' }} />
              <col style={{ width: '20%' }} />
              <col style={{ width: '10%' }} />
            </colgroup>
            <tbody className="bg-white dark:bg-neutral-900/50 divide-y divide-neutral-200 dark:divide-neutral-700">
              {sortedEntries.map((entry) => {
                const fullPath = normaliseFilePath(joinPath(directory, entry.name));
                const isChecked = selectedPaths.has(fullPath);
                const rowClickable = entry.isFile
                  ? !(Number.isFinite(entry.size) && entry.size > MAX_EDITOR_FILE_BYTES)
                  : true;
                const fileCategory = entry.isFile ? getFileCategory(entry) : null;
                return (
                  <tr
                    key={`${entry.name}-${entry.isFile ? 'file' : 'dir'}`}
                    className={cn(
                      'relative hover:bg-neutral-50 dark:hover:bg-neutral-800/50 transition-colors',
                      !entry.isFile && dropTargetPath === fullPath
                        ? 'ring-2 ring-white/60 ring-offset-1 ring-offset-transparent'
                        : '',
                      entry.isFile ? (rowClickable ? 'cursor-pointer' : 'cursor-not-allowed') : 'cursor-pointer',
                    )}
                    onMouseEnter={() => {
                      if (!entry.isFile) {
                        const dirPath = normaliseDirectory(joinPath(directory, entry.name));
                        scheduleHoverPrefetch(dirPath);
                      }
                    }}
                    draggable
                    onDragStart={(e) => {
                      // Only internal DnD when dragging from table
                      const paths =
                        selectedPaths.size > 0 && (isChecked || !entry.isFile) ? Array.from(selectedPaths) : [fullPath];
                      e.dataTransfer.effectAllowed = 'move';
                      e.dataTransfer.setData('application/json', JSON.stringify({ kind: 'move', paths }));
                      setInternalDrag(true);
                      setInternalDragCount(paths.length);
                      setInternalDragPos({ x: e.clientX ?? 0, y: e.clientY ?? 0 });
                    }}
                    onDragEnd={() => {
                      setInternalDrag(false);
                      setDropTargetPath(null);
                    }}
                    onDragOver={(e) => {
                      if (!entry.isFile) {
                        e.preventDefault();
                        e.dataTransfer.dropEffect = 'move';
                        setDropTargetPath(fullPath);
                      }
                    }}
                    onDragLeave={() => {
                      if (dropTargetPath === fullPath) setDropTargetPath(null);
                    }}
                    onDrop={(e) => {
                      if (!entry.isFile) {
                        e.preventDefault();
                        setDropTargetPath(null);
                        const text = e.dataTransfer.getData('application/json');
                        if (text) {
                          try {
                            const payload = JSON.parse(text);
                            if (payload?.kind === 'move' && Array.isArray(payload.paths)) {
                              const destinationDir = normaliseDirectory(joinPath(directory, entry.name));
                              // Prevent moving into itself/child
                              const safePaths = payload.paths.filter((p: string) => {
                                const normal = normaliseFilePath(p);
                                const dest = normaliseDirectory(destinationDir);
                                return !(normal === dest || normal.startsWith(dest + '/'));
                              });
                              if (safePaths.length > 0) {
                                void performMove(safePaths, destinationDir);
                              }
                              setInternalDrag(false);
                              return;
                            }
                          } catch {}
                        }
                      }
                    }}
                    onClick={() => {
                      if (entry.isFile) {
                        openEditor(entry);
                      } else {
                        openDirectory(entry);
                      }
                    }}
                  >
                    <td className="pl-4 pr-6 py-2 whitespace-nowrap">
                      <div className="flex items-center gap-3 text-sm">
                        <span onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                          <Checkbox
                            className="-ml-1"
                            checked={isChecked}
                            onChange={() => toggleSelectPath(fullPath)}
                            aria-label={`Select ${entry.name}`}
                          />
                        </span>
                        {entry.isFile ? (
                          (() => {
                            const Icon = fileCategory!.icon;
                            return <Icon className={cn('h-4 w-4', fileCategory!.color)} />;
                          })()
                        ) : (
                          <FolderIcon className="h-4 w-4 text-amber-500" />
                        )}
                        <span className="truncate text-neutral-900 dark:text-neutral-100">{entry.name}</span>
                      </div>
                      {/* Drop tooltip when dragging over a folder */}
                      {internalDrag && !entry.isFile && dropTargetPath === fullPath ? (
                        <div className="absolute right-3 top-1/2 -translate-y-1/2 rounded border border-neutral-200 bg-white/95 px-2 py-0.5 text-xs text-neutral-900 shadow-sm dark:border-neutral-700 dark:bg-neutral-900/95 dark:text-neutral-100">
                          Move to {normaliseDirectory(joinPath(directory, entry.name))}
                        </div>
                      ) : null}
                    </td>
                    <td className="pl-3 pr-6 py-2 whitespace-nowrap text-sm text-neutral-600 dark:text-neutral-400">
                      {entry.isFile ? formatBytes(entry.size) : '--'}
                    </td>
                    <td className="pl-3 pr-6 py-2 whitespace-nowrap text-sm text-neutral-600 dark:text-neutral-400">
                      {entry.modifiedAt ? new Date(entry.modifiedAt).toLocaleString() : ''}
                    </td>
                    <td className="px-6 py-2 whitespace-nowrap text-right text-sm" onClick={(e) => e.stopPropagation()}>
                      <div className="relative flex items-center justify-end">
                        <Button
                          variant="ghost"
                          size="md"
                          className="text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100"
                          onClick={(e) => {
                            const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                            const menuWidth = 176;
                            const padding = 8;
                            const preferredLeft = rect.left;
                            const left = Math.min(
                              window.innerWidth - padding - menuWidth,
                              Math.max(padding, preferredLeft),
                            );
                            const preferredTop = rect.bottom + 8;
                            const top = Math.min(window.innerHeight - padding - 10, Math.max(padding, preferredTop));
                            setMenuPosition({ left, top });
                            setMenuEntry(entry);
                            setOpenMenuPath((prev: string | null) => (prev === fullPath ? null : fullPath));
                          }}
                          aria-haspopup="menu"
                          aria-expanded={false}
                          aria-label="Open actions"
                        >
                          <EllipsisVerticalIcon className="w-5 h-5" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <EmptyState embedded title="Directory is empty" icon={<FolderIcon />} />
        )}
      </div>
    </>
  );
}
