import React from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@/components/ui/Button';
import { DocumentDuplicateIcon, ArchiveBoxIcon, TrashIcon } from '@heroicons/react/24/outline';
import { cn } from '@/utils/cn';
import type { Api, LoadFilesFn, NotifyFn } from './types';

export function MassActionsBar({
  selectedPaths,
  handleCopySelected,
  compressingSelected,
  setCompressingSelected,
  setOpBusy,
  api,
  selectedTenantId,
  serverId,
  notify,
  clearSelection,
  loadFiles,
  directory,
  setMassDeleteOpen,
}: {
  selectedPaths: Set<string>;
  handleCopySelected: () => void;
  compressingSelected: boolean;
  setCompressingSelected: React.Dispatch<React.SetStateAction<boolean>>;
  setOpBusy: React.Dispatch<React.SetStateAction<{ active: boolean; label: string }>>;
  api: Api;
  selectedTenantId: string | null;
  serverId: string | undefined;
  notify: NotifyFn;
  clearSelection: () => void;
  loadFiles: LoadFilesFn;
  directory: string;
  setMassDeleteOpen: React.Dispatch<React.SetStateAction<boolean>>;
}) {
  return (
    selectedPaths.size > 0 &&
    createPortal(
      <div
        className={cn(
          'fixed inset-x-0 bottom-0 z-[95] transition-all duration-200 ease-out',
          selectedPaths.size > 0 ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-4 pointer-events-none',
        )}
        aria-live="polite"
      >
        <div className="mx-auto max-w-2xl px-3 pb-[env(safe-area-inset-bottom)]">
          <div className="rounded-t-lg border border-neutral-200 dark:border-neutral-800 bg-white/95 dark:bg-neutral-900/95 shadow-2xl backdrop-blur px-3 py-2">
            <div className="flex items-center justify-between gap-3">
              <div className="text-sm text-neutral-700 dark:text-neutral-300">
                <span className="font-medium">{selectedPaths.size}</span> selected
              </div>
              <div className="flex items-center gap-2">
                <Button size="md" variant="secondary" onClick={handleCopySelected}>
                  <DocumentDuplicateIcon className="h-4 w-4 mr-1" />
                  Copy selected
                </Button>
                <Button
                  size="md"
                  variant="secondary"
                  isLoading={compressingSelected}
                  onClick={async () => {
                    if (!selectedTenantId || !serverId) return;
                    const paths = Array.from(selectedPaths);
                    if (paths.length === 0) return;
                    setCompressingSelected(true);
                    setOpBusy({ active: true, label: 'Compressing selected…' });
                    try {
                      await api.servers.compress(selectedTenantId, serverId, paths, '/');
                      notify({ type: 'success', title: 'Compress started' });
                      clearSelection();
                      await loadFiles(directory);
                    } catch (e) {
                      notify({
                        type: 'error',
                        title: 'Compress',
                        description: (e as Error)?.message || 'Failed to compress',
                      });
                    } finally {
                      setCompressingSelected(false);
                      setOpBusy({ active: false, label: '' });
                    }
                  }}
                >
                  <ArchiveBoxIcon className="h-4 w-4 mr-1" />
                  Compress selected
                </Button>
                <Button size="md" variant="destructive" onClick={() => setMassDeleteOpen(true)}>
                  <TrashIcon className="h-4 w-4 mr-1" />
                  Delete selected
                </Button>
                <Button size="md" variant="ghost" onClick={clearSelection}>
                  Clear
                </Button>
              </div>
            </div>
          </div>
        </div>
      </div>,
      document.body,
    )
  );
}
