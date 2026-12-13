import { DropdownScrollArea } from '@/components/ui/DropdownScrollArea';
import React from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDownTrayIcon,
  ArrowsRightLeftIcon,
  ArrowsPointingOutIcon,
  DocumentPlusIcon,
  PencilSquareIcon,
  TrashIcon,
  ArchiveBoxIcon,
  DocumentDuplicateIcon,
  PencilIcon,
} from '@heroicons/react/24/outline';
import type { Api, FileEntry, LoadFilesFn, NotifyFn } from './types';
import { getExtension } from './utils';

export function RowActionsMenu({
  openMenuPath,
  menuPosition,
  menuEntry,
  setOpenMenuPath,
  setMenuEntry,
  openEditor,
  setDownloadState,
  handleCopySingle,
  handleDuplicate,
  setRenameMode,
  setRenameState,
  setRenameValue,
  setDeleteState,
  setOpBusy,
  api,
  selectedTenantId,
  serverId,
  directory,
  notify,
  loadFiles,
}: {
  openMenuPath: string | null;
  menuPosition: { left: number; top: number } | null;
  menuEntry: FileEntry | null;
  setOpenMenuPath: React.Dispatch<React.SetStateAction<string | null>>;
  setMenuEntry: React.Dispatch<React.SetStateAction<FileEntry | null>>;
  openEditor: (entry: FileEntry) => void;
  setDownloadState: React.Dispatch<React.SetStateAction<{ open: boolean; path: string } | null>>;
  handleCopySingle: (path: string) => void;
  handleDuplicate: (path: string) => Promise<void>;
  setRenameMode: React.Dispatch<React.SetStateAction<'rename' | 'move'>>;
  setRenameState: React.Dispatch<React.SetStateAction<{ path: string; entry: FileEntry } | null>>;
  setRenameValue: React.Dispatch<React.SetStateAction<string>>;
  setDeleteState: React.Dispatch<React.SetStateAction<{ path: string; entry: FileEntry } | null>>;
  setOpBusy: React.Dispatch<React.SetStateAction<{ active: boolean; label: string }>>;
  api: Api;
  selectedTenantId: string | null;
  serverId: string | undefined;
  directory: string;
  notify: NotifyFn;
  loadFiles: LoadFilesFn;
}) {
  return openMenuPath && menuPosition && menuEntry
    ? createPortal(
        <>
          <div
            className="fixed inset-0 z-[80]"
            onClick={() => {
              setOpenMenuPath(null);
              setMenuEntry(null);
            }}
          />
          <div
            className="fixed z-[90] w-44 rounded-md border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-xl p-1 animate-dropdown-in"
            role="menu"
            style={{ left: menuPosition.left, top: menuPosition.top }}
            onClick={(e) => e.stopPropagation()}
          >
            <DropdownScrollArea>
              {menuEntry.isFile ? (
                <button
                  className="w-full inline-flex items-center justify-start gap-2 text-left px-2 py-1.5 rounded-md text-xs text-neutral-700 hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-neutral-800"
                  role="menuitem"
                  onClick={() => {
                    setOpenMenuPath(null);
                    const entry = menuEntry;
                    setMenuEntry(null);
                    if (entry) openEditor(entry);
                  }}
                >
                  <PencilSquareIcon className="w-4 h-4" />
                  <span className="text-sm font-medium">Edit</span>
                </button>
              ) : null}
              {menuEntry.isFile ? (
                <button
                  className="w-full inline-flex items-center justify-start gap-2 text-left px-2 py-1.5 rounded-md text-xs text-neutral-700 hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-neutral-800"
                  role="menuitem"
                  onClick={() => {
                    const path = openMenuPath;
                    setOpenMenuPath(null);
                    setMenuEntry(null);
                    if (path) setDownloadState({ open: true, path });
                  }}
                >
                  <ArrowDownTrayIcon className="w-4 h-4" />
                  <span className="text-sm font-medium">Download</span>
                </button>
              ) : null}
              {menuEntry.isFile ? (
                <button
                  className="w-full inline-flex items-center justify-start gap-2 text-left px-2 py-1.5 rounded-md text-xs text-neutral-700 hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-neutral-800"
                  role="menuitem"
                  onClick={() => {
                    const path = openMenuPath;
                    setOpenMenuPath(null);
                    const entry = menuEntry;
                    setMenuEntry(null);
                    if (entry && path) handleCopySingle(path);
                  }}
                >
                  <DocumentDuplicateIcon className="w-4 h-4" />
                  <span className="text-sm font-medium">Copy</span>
                </button>
              ) : null}
              {menuEntry.isFile ? (
                <button
                  className="w-full inline-flex items-center justify-start gap-2 text-left px-2 py-1.5 rounded-md text-xs text-neutral-700 hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-neutral-800"
                  role="menuitem"
                  onClick={() => {
                    const path = openMenuPath;
                    setOpenMenuPath(null);
                    setMenuEntry(null);
                    if (path) void handleDuplicate(path);
                  }}
                >
                  <DocumentPlusIcon className="w-4 h-4" />
                  <span className="text-sm font-medium">Duplicate</span>
                </button>
              ) : null}
              {/* Move to... (alias of rename) */}
              <button
                className="w-full inline-flex items-center justify-start gap-2 text-left px-2 py-1.5 rounded-md text-xs text-neutral-700 hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-neutral-800"
                role="menuitem"
                onClick={() => {
                  const entry = menuEntry;
                  const path = openMenuPath;
                  setOpenMenuPath(null);
                  setMenuEntry(null);
                  if (entry && path) {
                    setRenameMode('move');
                    setRenameState({ entry, path });
                    setRenameValue(path); // prefill with full path
                  }
                }}
              >
                <ArrowsRightLeftIcon className="w-4 h-4" />
                <span className="text-sm font-medium">Move</span>
              </button>
              <button
                className="w-full inline-flex items-center justify-start gap-2 text-left px-2 py-1.5 rounded-md text-xs text-neutral-700 hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-neutral-800"
                role="menuitem"
                onClick={() => {
                  const entry = menuEntry;
                  const path = openMenuPath;
                  setOpenMenuPath(null);
                  setMenuEntry(null);
                  if (entry && path) {
                    setRenameMode('rename');
                    setRenameState({ entry, path });
                    setRenameValue(entry.name);
                  }
                }}
              >
                <PencilIcon className="w-4 h-4" />
                <span className="text-sm font-medium">Rename</span>
              </button>
              {/* Decompress (archives only) */}
              {menuEntry &&
              menuEntry.isFile &&
              new Set(['zip', 'tar', 'gz', 'tgz', 'bz2', 'xz', '7z', 'rar']).has(getExtension(menuEntry.name)) ? (
                <button
                  className="w-full inline-flex items-center justify-start gap-2 text-left px-2 py-1.5 rounded-md text-xs text-neutral-700 hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-neutral-800"
                  role="menuitem"
                  onClick={async () => {
                    const path = openMenuPath;
                    setOpenMenuPath(null);
                    setMenuEntry(null);
                    if (path) {
                      setOpBusy({ active: true, label: 'Decompressing…' });
                      try {
                        await api.servers.decompress(selectedTenantId!, serverId!, path, directory);
                        notify({ type: 'success', title: 'Archive decompressed' });
                        await loadFiles(directory);
                      } catch (e) {
                        notify({
                          type: 'error',
                          title: 'Decompress',
                          description: (e as Error)?.message || 'Failed to decompress',
                        });
                      } finally {
                        setOpBusy({ active: false, label: '' });
                      }
                    }
                  }}
                >
                  <ArrowsPointingOutIcon className="w-4 h-4" />
                  <span className="text-sm font-medium">Decompress</span>
                </button>
              ) : null}
              {/* Compress single item */}
              <button
                className="w-full inline-flex items-center justify-start gap-2 text-left px-2 py-1.5 rounded-md text-xs text-neutral-700 hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-neutral-800"
                role="menuitem"
                onClick={async () => {
                  const path = openMenuPath;
                  setOpenMenuPath(null);
                  setMenuEntry(null);
                  if (path) {
                    setOpBusy({ active: true, label: 'Compressing…' });
                    try {
                      await api.servers.compress(selectedTenantId!, serverId!, [path], '/');
                      notify({ type: 'success', title: 'Compress started' });
                      await loadFiles(directory);
                    } catch (e) {
                      notify({
                        type: 'error',
                        title: 'Compress',
                        description: (e as Error)?.message || 'Failed to compress',
                      });
                    } finally {
                      setOpBusy({ active: false, label: '' });
                    }
                  }
                }}
              >
                <ArchiveBoxIcon className="w-4 h-4" />
                <span className="text-sm font-medium">Compress</span>
              </button>
              <button
                className="w-full inline-flex items-center justify-start gap-2 text-left px-2 py-1.5 rounded-md text-xs text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/30"
                role="menuitem"
                onClick={() => {
                  const entry = menuEntry;
                  const path = openMenuPath;
                  setOpenMenuPath(null);
                  setMenuEntry(null);
                  if (entry && path) setDeleteState({ entry, path });
                }}
              >
                <TrashIcon className="w-4 h-4" />
                <span className="text-sm font-medium">Delete</span>
              </button>
            </DropdownScrollArea>
          </div>
        </>,
        document.body,
      )
    : null;
}
