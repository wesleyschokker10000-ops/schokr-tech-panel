import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

type LabelPosition = {
  left: number;
  top: number;
  fontSize: string;
  lineHeight: string;
  fontWeight: string;
  letterSpacing: string;
};
const initialLabel: LabelPosition = {
  left: 9,
  top: 5,
  fontSize: '14px',
  lineHeight: '20px',
  fontWeight: '500',
  letterSpacing: '-.1px',
};

/** The surface and its single visible balance move together in both directions. */
export function MorphingPopover({
  open,
  trigger,
  label,
  children,
  onClose,
}: {
  open: boolean;
  trigger: ReactNode;
  label: ReactNode;
  onClose: () => void;
  children: ReactNode;
}) {
  const visibleTriggerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({
    width: 100,
    height: 30,
    expandedHeight: 260,
    source: initialLabel,
    target: initialLabel,
  });
  useLayoutEffect(() => {
    const measure = () => {
      const triggerElement = triggerRef.current;
      const content = contentRef.current;
      if (!triggerElement || !content) return;
      function position(element: HTMLElement | null, parent: HTMLElement): LabelPosition {
        if (!element) return initialLabel;
        const bounds = element.getBoundingClientRect();
        const origin = parent.getBoundingClientRect();
        const style = getComputedStyle(element);
        return {
          left: bounds.left - origin.left + 1,
          top: bounds.top - origin.top + 1,
          fontSize: style.fontSize,
          lineHeight: style.lineHeight,
          fontWeight: style.fontWeight,
          letterSpacing: style.letterSpacing,
        };
      }
      const next = {
        width: triggerElement.offsetWidth,
        height: triggerElement.offsetHeight,
        expandedHeight: content.scrollHeight,
        source: position(triggerElement.querySelector('[data-morph-source]'), triggerElement),
        target: position(content.querySelector('[data-morph-target]'), content),
      };
      setSize((previous) => (JSON.stringify(previous) === JSON.stringify(next) ? previous : next));
    };
    measure();
    const observer = new ResizeObserver(measure);
    if (triggerRef.current) observer.observe(triggerRef.current);
    if (contentRef.current) observer.observe(contentRef.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      onClose();
      requestAnimationFrame(() => visibleTriggerRef.current?.querySelector('button')?.focus({ preventScroll: true }));
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  return (
    <div className="relative" data-morph-popover data-open={open}>
      <div ref={triggerRef} aria-hidden="true" inert className="invisible pointer-events-none">
        {trigger}
      </div>
      <div
        className="morph-popover absolute right-0 top-0 overflow-hidden rounded-md border border-gray-200 bg-gray-200 dark:border-white/5 dark:bg-[#121212]"
        style={{
          width: open ? 'min(18rem, calc(100vw - 4.5rem))' : size.width + 2,
          height: (open ? size.expandedHeight : size.height) + 2,
        }}
      >
        <div
          ref={visibleTriggerRef}
          inert={open}
          aria-hidden={open}
          className="morph-popover-trigger absolute inset-x-0 top-0 flex justify-end"
        >
          {trigger}
        </div>
        <div
          ref={contentRef}
          inert={!open}
          aria-hidden={!open}
          className="morph-popover-content"
          style={{ width: 'min(calc(18rem - 2px), calc(100vw - 4.5rem - 2px))', paddingTop: size.height }}
        >
          {children}
        </div>
        <span
          aria-hidden="true"
          data-morph-balance
          className={`credit-morph-balance pointer-events-none absolute z-10 whitespace-nowrap tabular-nums ${open ? 'text-neutral-900 dark:text-neutral-100' : 'text-gray-700 dark:text-neutral-300'}`}
          style={open ? size.target : size.source}
        >
          {label}
        </span>
      </div>
    </div>
  );
}
