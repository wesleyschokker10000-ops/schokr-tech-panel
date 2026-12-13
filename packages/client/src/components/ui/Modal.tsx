import React, { useEffect, useId } from 'react';
import { useExitPresence } from '@/hooks/useExitPresence';
import { createPortal } from 'react-dom';
import { cn } from '@/utils/cn';

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  headerMedia?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
  zIndex?: number;
  contentClassName?: string;
  closable?: boolean;
  footer?: React.ReactNode;
  form?: React.ReactElement<{ children?: React.ReactNode }>;
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  headerMedia,
  children,
  className,
  zIndex,
  contentClassName,
  closable = true,
  footer,
  form,
}: ModalProps) {
  const isVisible = useExitPresence(open, 200);
  const titleId = useId();

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape' && open && closable) onClose();
    }
    if (open) document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose, closable]);

  if (!isVisible) return null;

  const content = (
    <div className="fixed inset-0 pointer-events-auto" style={{ zIndex: zIndex ?? 90 }} aria-hidden={!open}>
      {/* Backdrop */}
      <div
        className={cn(
          'absolute inset-0 bg-black/30 dark:bg-black/30 transition-opacity duration-200',
          open ? 'opacity-100' : 'opacity-0',
          closable ? 'cursor-pointer' : 'cursor-default',
        )}
        onClick={closable ? onClose : undefined}
      />

      {/* Panel */}
      <div className="absolute inset-0 grid place-items-center overflow-y-auto p-4 sm:p-8 pointer-events-none">
        <div
          className={cn(
            'relative w-[480px] max-w-[calc(100vw-2rem)] pointer-events-auto origin-center rounded-xl border border-neutral-200 bg-neutral-50 p-1 shadow-xl dark:border-white/15 dark:bg-neutral-950 cursor-auto',
            open ? 'animate-modal-in' : 'animate-modal-out',
            className,
          )}
          role="dialog"
          aria-modal="true"
          aria-labelledby={title ? titleId : undefined}
          inert={!open}
          onClick={(e) => e.stopPropagation()}
        >
          {(() => {
            const layout = (
              <>
                <div
                  data-modal-surface
                  className="overflow-hidden rounded-lg border border-neutral-200 bg-white dark:border-white/10 dark:bg-neutral-900"
                >
                  {headerMedia}
                  {title && (
                    <div className="px-4 pt-4 pb-3">
                      <h2
                        id={titleId}
                        className="text-base font-semibold tracking-tight text-neutral-900 dark:text-neutral-100"
                      >
                        {title}
                      </h2>
                      {subtitle && (
                        <p className="mt-2 text-sm leading-5 text-neutral-500 dark:text-neutral-400">{subtitle}</p>
                      )}
                    </div>
                  )}
                  {children != null && (
                    <div
                      className={cn(
                        'max-h-[calc(100dvh-12rem)] overflow-y-auto overscroll-contain p-4',
                        title && 'pt-1',
                        contentClassName,
                      )}
                    >
                      {children}
                    </div>
                  )}
                </div>
                {footer && (
                  <div data-modal-footer className="px-1 pt-1">
                    {footer}
                  </div>
                )}
              </>
            );
            return form ? React.cloneElement(form, { children: layout }) : layout;
          })()}
        </div>
      </div>
    </div>
  );

  if (typeof document === 'undefined') return content;
  return createPortal(content, document.body);
}

export function ModalFooter({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        'flex min-h-10 flex-wrap items-center justify-end gap-2 [&>[data-dialog-cancel]]:mr-auto [&>[data-dialog-cancel]]:order-first',
        className,
      )}
      {...props}
    />
  );
}

export default Modal;
