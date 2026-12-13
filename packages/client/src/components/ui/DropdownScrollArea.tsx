import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronDownIcon } from '@heroicons/react/24/outline';

/** Edge hints stay out of the option list and disappear once that edge is reached. */
export function DropdownScrollArea({ children, maxHeight }: { children: ReactNode; maxHeight?: number | string }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [availableHeight, setAvailableHeight] = useState(320);
  const viewportRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ up: false, down: false });

  useLayoutEffect(() => {
    if (maxHeight !== undefined) return;
    const measure = () => {
      const viewport = window.visualViewport;
      const bottom = (viewport?.offsetTop ?? 0) + (viewport?.height ?? window.innerHeight);
      setAvailableHeight(Math.max(0, Math.min(320, bottom - (rootRef.current?.getBoundingClientRect().top ?? 0) - 12)));
    };
    measure();
    window.addEventListener('resize', measure);
    window.visualViewport?.addEventListener('resize', measure);
    return () => {
      window.removeEventListener('resize', measure);
      window.visualViewport?.removeEventListener('resize', measure);
    };
  }, [maxHeight]);

  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    const content = contentRef.current;
    if (!viewport || !content) return;
    const measure = () => {
      const up = viewport.scrollTop > 1;
      const down = viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop > 1;
      setEdges((previous) => (previous.up === up && previous.down === down ? previous : { up, down }));
    };
    measure();
    viewport.addEventListener('scroll', measure, { passive: true });
    const observer = new ResizeObserver(measure);
    observer.observe(viewport);
    observer.observe(content);
    return () => {
      viewport.removeEventListener('scroll', measure);
      observer.disconnect();
    };
  }, []);

  function scroll(direction: number) {
    const viewport = viewportRef.current;
    viewport?.scrollBy({
      top: direction * Math.max(80, viewport.clientHeight * 0.7),
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    });
  }

  return (
    <div ref={rootRef} className="dropdown-scroll" style={{ maxHeight: maxHeight ?? availableHeight }}>
      <div ref={viewportRef} className="dropdown-scroll-viewport">
        <div ref={contentRef}>{children}</div>
      </div>
      {(['up', 'down'] as const).map(
        (direction) =>
          edges[direction] && (
            <button
              key={direction}
              type="button"
              className="dropdown-scroll-hint"
              data-direction={direction}
              aria-label={`Scroll ${direction} for more options`}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => scroll(direction === 'up' ? -1 : 1)}
            >
              <ChevronDownIcon className="size-4" aria-hidden="true" />
            </button>
          ),
      )}
    </div>
  );
}
