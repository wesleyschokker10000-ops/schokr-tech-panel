import { createPortal } from 'react-dom';
import Spinner from '@/components/ui/Spinner';
import { Button } from '@/components/ui/Button';
import { ClipboardDocumentCheckIcon, XMarkIcon } from '@heroicons/react/24/outline';
import { cn } from '@/utils/cn';
import { getNameFromPath } from './utils';

export function InternalDragChip({
  internalDrag,
  internalDragPos,
  internalDragCount,
}: {
  internalDrag: boolean;
  internalDragPos: { x: number; y: number };
  internalDragCount: number;
}) {
  return (
    internalDrag &&
    createPortal(
      <div
        className="fixed z-[120] pointer-events-none select-none"
        style={{ left: internalDragPos.x + 12, top: internalDragPos.y + 12 }}
      >
        <div className="px-2 py-1 rounded-md bg-neutral-900/90 text-white text-xs shadow-lg border border-neutral-800">
          Moving {internalDragCount} item{internalDragCount === 1 ? '' : 's'}
        </div>
      </div>,
      document.body,
    )
  );
}

export function IndexingNotification({
  indexingState,
}: {
  indexingState: { open: boolean; total: number; completed: number; current: string };
}) {
  return createPortal(
    <div
      className={cn(
        'fixed right-4 bottom-4 z-[100] transition-all duration-150 ease-out',
        indexingState.open ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-4 pointer-events-none',
      )}
    >
      <div className="w-[280px] rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white/95 dark:bg-neutral-900/95 shadow-xl backdrop-blur px-3 py-2">
        <div className="text-xs font-medium text-neutral-800 dark:text-neutral-100">Indexing files...</div>
        <div className="mt-0.5 text-[11px] text-neutral-500 dark:text-neutral-400">
          {indexingState.completed}/{indexingState.total} directories
        </div>
        <div className="mt-2 h-2 w-full rounded-full bg-neutral-200 dark:bg-neutral-800 overflow-hidden">
          <div
            className="h-full bg-white transition-all duration-150"
            style={{
              width: `${indexingState.total > 0 ? Math.min(100, Math.round((indexingState.completed / Math.max(1, indexingState.total)) * 100)) : 0}%`,
            }}
          />
        </div>
        {indexingState.current ? (
          <div
            className="mt-1 text-[11px] text-neutral-500 dark:text-neutral-400 truncate"
            title={indexingState.current}
          >
            {indexingState.current}
          </div>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}

export function ClipboardPanel({
  clipboardPaths,
  pasting,
  pasteProgress,
  handlePasteClipboard,
  clearClipboard,
  removeFromClipboard,
}: {
  clipboardPaths: string[];
  pasting: boolean;
  pasteProgress: { total: number; done: number };
  handlePasteClipboard: () => Promise<void>;
  clearClipboard: () => void;
  removeFromClipboard: (path: string) => void;
}) {
  return createPortal(
    <div
      className={cn(
        'fixed right-4 bottom-4 z-[101] transition-all duration-150 ease-out',
        clipboardPaths.length > 0 ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-4 pointer-events-none',
      )}
    >
      <div className="w-[320px] max-h-[40vh] rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white/95 dark:bg-neutral-900/95 shadow-xl backdrop-blur flex flex-col">
        <div className="px-3 py-2 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between">
          <div className="text-xs font-medium text-neutral-800 dark:text-neutral-100">
            Clipboard{' '}
            <span className="text-neutral-500 dark:text-neutral-400 font-normal">({clipboardPaths.length})</span>
          </div>
          <div className="flex items-center gap-1">
            <Button
              size="sm"
              variant="secondary"
              onClick={handlePasteClipboard}
              disabled={pasting || clipboardPaths.length === 0}
            >
              <ClipboardDocumentCheckIcon className="h-4 w-4 mr-1" />
              {pasting ? `Pasting ${pasteProgress.done}/${pasteProgress.total}` : 'Paste here'}
            </Button>
            <Button size="sm" variant="ghost" onClick={clearClipboard} disabled={pasting}>
              Clear
            </Button>
          </div>
        </div>
        <div className="px-2 py-2 overflow-auto">
          {clipboardPaths.length === 0 ? (
            <div className="text-[11px] text-neutral-500 dark:text-neutral-400 px-2 py-3">No items</div>
          ) : (
            <ul className="space-y-1">
              {clipboardPaths.map((p) => {
                const name = getNameFromPath(p);
                return (
                  <li
                    key={p}
                    className="flex items-center justify-between gap-2 px-2 py-1 rounded-md hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors"
                  >
                    <div className="text-[12px] text-neutral-700 dark:text-neutral-300 truncate" title={p}>
                      {name}
                    </div>
                    <div className="flex items-center gap-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => removeFromClipboard(p)}
                        disabled={pasting}
                        aria-label="Remove"
                      >
                        <XMarkIcon className="h-4 w-4" />
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

export function OperationBanner({ opBusy }: { opBusy: { active: boolean; label: string } }) {
  return createPortal(
    <div
      className={cn(
        'fixed right-4 bottom-4 z-[102] transition-all duration-150 ease-out',
        opBusy.active ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-4 pointer-events-none',
      )}
      aria-live="polite"
    >
      <div className="min-w-[220px] rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white/95 dark:bg-neutral-900/95 shadow-xl backdrop-blur px-3 py-2">
        <div className="flex items-center gap-2">
          <Spinner size="sm" />
          <div className="text-xs text-neutral-700 dark:text-neutral-300">{opBusy.label || 'Working…'}</div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
