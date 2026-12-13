import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/utils/cn';

type AlertType = 'success' | 'error' | 'warning' | 'info';

export interface AlertOptions {
  title?: string;
  description?: string;
  type?: AlertType;
  durationMs?: number;
}

interface AlertItem extends Required<AlertOptions> {
  id: string;
  state: 'entering' | 'visible' | 'leaving';
}

interface AlertContextValue {
  notify: (options: AlertOptions) => void;
}

const AlertContext = createContext<AlertContextValue | undefined>(undefined);

const EASE = 'cubic-bezier(0.16,1,0.3,1)';

function defaultTitle(type: AlertType): string {
  if (type === 'success') return 'Success';
  if (type === 'error') return 'Error';
  if (type === 'warning') return 'Warning';
  return 'Notice';
}

// ── Single Toast Card ─────────────────────────────────────────────────────────

interface ToastCardProps {
  item: AlertItem;
  onDismiss: (id: string) => void;
}

function ToastCard({ item, onDismiss }: ToastCardProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef({ active: false, startY: 0, dy: 0 });
  const [dragging, setDragging] = useState(false);
  const [dy, setDy] = useState(0);
  const [flying, setFlying] = useState(false);

  const entering = item.state === 'entering';
  const leaving = item.state === 'leaving';

  const handlePointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    dragRef.current = { active: true, startY: e.clientY, dy: 0 };
    setDragging(true);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!dragRef.current.active) return;
    const raw = e.clientY - dragRef.current.startY;
    const newDy = Math.max(0, raw);
    dragRef.current.dy = newDy;
    setDy(newDy);
  };

  const handlePointerUp = () => {
    if (!dragRef.current.active) return;
    dragRef.current.active = false;
    setDragging(false);

    const height = cardRef.current?.offsetHeight ?? 76;
    const threshold = Math.max(60, height * 0.35);
    if (dragRef.current.dy > threshold) {
      setFlying(true);
      setDy(height + 40);
      setTimeout(() => onDismiss(item.id), 220);
    } else {
      setDy(0);
    }
  };

  let transform = '';
  let opacity = 1;
  if (leaving || flying) {
    transform = `translateY(${Math.max(dy, (cardRef.current?.offsetHeight ?? 76) + 40)}px) scale(0.98)`;
    opacity = 0;
  } else if (dragging) {
    transform = `translateY(${dy}px)`;
  }
  const transition = dragging ? 'none' : `opacity 220ms ${EASE}, transform 280ms ${EASE}`;

  return (
    <div
      ref={cardRef}
      className={cn('pointer-events-auto', entering && 'animate-modal-in')}
      style={{
        opacity,
        transform,
        transition,
        cursor: dragging ? 'grabbing' : 'grab',
        userSelect: 'none',
        touchAction: 'pan-x',
      }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
    >
      <div
        className={cn(
          'group relative flex w-full items-start overflow-hidden rounded-lg border px-3.5 py-3 pr-9',
          'border-neutral-200 bg-white text-neutral-950',
          'dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-50',
          'will-change-transform',
        )}
        role="status"
        aria-live="polite"
      >
        {/* Text */}
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold leading-snug text-neutral-900 dark:text-neutral-50">{item.title}</p>
          {item.description ? (
            <p className="mt-0.5 text-[13px] leading-relaxed text-neutral-500 dark:text-neutral-400">
              {item.description}
            </p>
          ) : null}
        </div>

        <button
          type="button"
          aria-label="Dismiss"
          onClick={() => onDismiss(item.id)}
          className="absolute right-1.5 top-1/2 inline-flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md border border-transparent text-neutral-400 transition-colors hover:border-neutral-300 hover:bg-neutral-100 hover:text-neutral-600 dark:text-neutral-500 dark:hover:border-neutral-700 dark:hover:bg-neutral-800 dark:hover:text-neutral-300"
        >
          <svg viewBox="0 0 10 10" fill="currentColor" width="10" height="10">
            <path d="M1.28 1.28a.75.75 0 0 1 1.06 0L5 3.94l2.66-2.66a.75.75 0 0 1 1.06 1.06L6.06 5l2.66 2.66a.75.75 0 1 1-1.06 1.06L5 6.06 2.34 8.72a.75.75 0 0 1-1.06-1.06L3.94 5 1.28 2.34a.75.75 0 0 1 0-1.06Z" />
          </svg>
        </button>
      </div>
    </div>
  );
}

// ── Provider ─────────────────────────────────────────────────────────────────

export const AlertProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [items, setItems] = useState<AlertItem[]>([]);
  const idRef = useRef(0);
  const timers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  const dismiss = useCallback((id: string) => {
    const existing = timers.current.get(id);
    if (existing != null) {
      clearTimeout(existing);
      timers.current.delete(id);
    }

    setItems((prev) =>
      prev.map((x) => (x.id === id && x.state !== 'leaving' ? { ...x, state: 'leaving' as const } : x)),
    );
    setTimeout(() => {
      setItems((prev) => prev.filter((x) => x.id !== id));
    }, 380);
  }, []);

  const notify = useCallback(
    (options: AlertOptions) => {
      const id = String(++idRef.current);
      const item: AlertItem = {
        id,
        title: options.title ?? defaultTitle(options.type ?? 'info'),
        description: options.description ?? '',
        type: options.type ?? 'info',
        durationMs: options.durationMs ?? 4500,
        state: 'entering',
      };

      setItems((prev) => [item, ...prev].slice(0, 5));

      // Keep `entering` long enough for the dialog-style entrance animation
      // (animate-modal-in, 180ms) to play before flipping to `visible`.
      setTimeout(() => {
        setItems((prev) => prev.map((x) => (x.id === id ? { ...x, state: 'visible' as const } : x)));
      }, 220);

      if (item.durationMs > 0) {
        const t = setTimeout(() => dismiss(id), item.durationMs);
        timers.current.set(id, t);
      }
    },
    [dismiss],
  );

  useEffect(() => {
    const activeIds = new Set(items.map((item) => item.id));
    timers.current.forEach((timer, id) => {
      if (!activeIds.has(id)) {
        clearTimeout(timer);
        timers.current.delete(id);
      }
    });
  }, [items]);

  useEffect(() => {
    const activeTimers = timers.current;
    return () => {
      activeTimers.forEach((timer) => clearTimeout(timer));
      activeTimers.clear();
    };
  }, []);

  const value = useMemo<AlertContextValue>(() => ({ notify }), [notify]);

  const portal = (
    <div className="pointer-events-none fixed bottom-4 left-1/2 z-[300] flex w-full max-w-sm -translate-x-1/2 flex-col items-center gap-2 px-4">
      {items.map((item) => (
        <ToastCard key={item.id} item={item} onDismiss={dismiss} />
      ))}
    </div>
  );

  return (
    <AlertContext.Provider value={value}>
      {children}
      {typeof document !== 'undefined' ? createPortal(portal, document.body) : portal}
    </AlertContext.Provider>
  );
};

// ── Hook ─────────────────────────────────────────────────────────────────────

export function useAlert() {
  const ctx = useContext(AlertContext);
  if (!ctx) throw new Error('useAlert must be used within AlertProvider');
  return ctx;
}
