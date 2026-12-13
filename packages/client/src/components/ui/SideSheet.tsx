import React, { useEffect, useRef } from 'react';
import { useExitPresence } from '@/hooks/useExitPresence';
import { createPortal } from 'react-dom';
import { Button } from './Button';
import { ModalFooter } from './Modal';
import { XMarkIcon } from '@heroicons/react/24/outline';

interface SideSheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  closeDisabled?: boolean;
  hideClose?: boolean;
}

export function SideSheet({
  open,
  onClose,
  title,
  children,
  footer,
  closeDisabled = false,
  hideClose = false,
}: SideSheetProps) {
  const mounted = useExitPresence(open, 260);
  const closeDisabledRef = useRef(closeDisabled);
  closeDisabledRef.current = closeDisabled;
  const openRef = useRef(open);
  openRef.current = open;
  const panelRef = useRef<HTMLElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!mounted) return;
    previousFocusRef.current = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const focusFrame = requestAnimationFrame(() => {
      if (panelRef.current && !panelRef.current.contains(document.activeElement))
        panelRef.current.focus({ preventScroll: true });
    });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && openRef.current && !closeDisabledRef.current) onCloseRef.current();
      if (!openRef.current || event.key !== 'Tab' || !panelRef.current) return;
      const focusable = Array.from(
        panelRef.current.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || document.activeElement === panelRef.current)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      cancelAnimationFrame(focusFrame);
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
      previousFocusRef.current?.focus({ preventScroll: true });
    };
  }, [mounted]);

  if (!mounted || typeof document === 'undefined') return null;

  const content = (
    <div className="fixed inset-0 z-[200]" aria-hidden={!open}>
      <button
        type="button"
        aria-label={`Close ${title}`}
        tabIndex={-1}
        disabled={closeDisabled}
        onClick={() => onCloseRef.current()}
        className="side-sheet-backdrop absolute inset-0 w-full cursor-default"
        data-state={open ? 'open' : 'closed'}
      />
      <div className="side-sheet-blur side-sheet-blur-near" data-state={open ? 'open' : 'closed'} />
      <div className="side-sheet-blur side-sheet-blur-mid" data-state={open ? 'open' : 'closed'} />
      <div className="side-sheet-blur side-sheet-blur-far" data-state={open ? 'open' : 'closed'} />
      <section
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        inert={!open}
        data-state={open ? 'open' : 'closed'}
        className="side-sheet-panel absolute inset-0 flex flex-col overflow-hidden bg-neutral-50 p-1 shadow-2xl outline-none dark:bg-neutral-950 sm:inset-y-3 sm:right-3 sm:left-auto sm:w-[min(48rem,calc(100vw-1.5rem))] sm:rounded-xl sm:border sm:border-neutral-200 dark:sm:border-white/15"
      >
        {!hideClose && (
          <button
            type="button"
            onClick={() => onCloseRef.current()}
            disabled={closeDisabled}
            aria-label={`Close ${title}`}
            className="absolute right-3 top-3 z-10 inline-flex size-8 items-center justify-center rounded-md text-neutral-500 transition-colors hover:bg-neutral-100 hover:text-neutral-900 focus-ring disabled:cursor-not-allowed disabled:opacity-50 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-neutral-100"
          >
            <XMarkIcon className="size-5" />
          </button>
        )}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain rounded-lg border border-neutral-200 bg-white dark:border-white/10 dark:bg-neutral-900">
          {children}
        </div>
        <div className="shrink-0 px-1 pt-3 pb-[env(safe-area-inset-bottom)] [&>div]:min-h-10">
          <div className="w-full">
            {footer ?? (
              <ModalFooter>
                <Button
                  type="button"
                  variant="ghost"
                  data-dialog-cancel="true"
                  disabled={closeDisabled}
                  onClick={() => onCloseRef.current()}
                >
                  Close
                </Button>
              </ModalFooter>
            )}
          </div>
        </div>
      </section>
    </div>
  );

  return createPortal(content, document.body);
}
