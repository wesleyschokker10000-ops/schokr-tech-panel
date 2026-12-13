import React, { createContext, useCallback, useContext, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { cn } from '@/utils/cn';
import { PlaceholderPattern } from '@/components/ui/PlaceholderPattern';

interface TabsContextType {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  triggerRefs: React.RefObject<Map<string, HTMLButtonElement>>;
}

const TabsContext = createContext<TabsContextType | null>(null);

function useTabsContext() {
  const ctx = useContext(TabsContext);
  if (!ctx) throw new Error('Tabs components must be used within a Tabs provider');
  return ctx;
}

interface TabsProps {
  defaultValue: string;
  value?: string;
  onValueChange?: (value: string) => void;
  children: React.ReactNode;
  className?: string;
}

export function Tabs({ defaultValue, value, onValueChange, children, className }: TabsProps) {
  const [internalValue, setInternalValue] = useState(defaultValue);
  const activeTab = value ?? internalValue;
  const triggerRefs = useRef(new Map<string, HTMLButtonElement>());

  const setActiveTab = useCallback(
    (tab: string) => {
      if (value === undefined) setInternalValue(tab);
      onValueChange?.(tab);
    },
    [value, onValueChange],
  );

  const contextValue = useMemo(() => ({ activeTab, setActiveTab, triggerRefs }), [activeTab, setActiveTab]);

  return (
    <TabsContext.Provider value={contextValue}>
      <div className={cn('w-full', className)}>{children}</div>
    </TabsContext.Provider>
  );
}

interface TabsListProps {
  children: React.ReactNode;
  className?: string;
}

export function TabsList({ children, className }: TabsListProps) {
  const { activeTab, triggerRefs } = useTabsContext();
  const listRef = useRef<HTMLDivElement>(null);
  const [indicator, setIndicator] = useState({ left: 0, width: 0, visible: false });

  useLayoutEffect(() => {
    const el = triggerRefs.current.get(activeTab);
    const list = listRef.current;
    if (!el || !list) {
      setIndicator((s) => (s.visible ? { ...s, visible: false } : s));
      return;
    }
    setIndicator({ left: el.offsetLeft, width: el.offsetWidth, visible: true });

    function onResize() {
      const el2 = triggerRefs.current.get(activeTab);
      if (!el2) return;
      setIndicator({ left: el2.offsetLeft, width: el2.offsetWidth, visible: true });
    }
    window.addEventListener('resize', onResize);
    const observer = new ResizeObserver(onResize);
    observer.observe(list);
    return () => {
      window.removeEventListener('resize', onResize);
      observer.disconnect();
    };
  }, [activeTab]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div
      ref={listRef}
      className={cn(
        'relative inline-flex items-stretch overflow-hidden rounded-lg bg-white dark:bg-neutral-700/50',
        className,
      )}
    >
      {/* Sliding active tab */}
      <span
        aria-hidden
        className="pointer-events-none absolute inset-y-0 z-0 flex items-center justify-center overflow-hidden rounded-lg border border-neutral-300 bg-neutral-200 shadow-sm dark:border-neutral-600 dark:bg-neutral-900 dark:shadow-none"
        style={{
          left: indicator.left,
          width: indicator.width,
          opacity: indicator.visible ? 1 : 0,
          transition:
            'left 220ms cubic-bezier(0.16, 1, 0.3, 1), width 220ms cubic-bezier(0.16, 1, 0.3, 1), opacity 150ms ease',
        }}
      >
        <PlaceholderPattern className="h-full w-full stroke-neutral-400 dark:stroke-neutral-600" patternSize={6} />
      </span>
      {children}
    </div>
  );
}

interface TabsTriggerProps {
  value: string;
  children: React.ReactNode;
  className?: string;
}

export function TabsTrigger({ value, children, className }: TabsTriggerProps) {
  const { activeTab, setActiveTab, triggerRefs } = useTabsContext();
  const isActive = activeTab === value;

  return (
    <button
      ref={(el) => {
        if (el) triggerRefs.current.set(value, el);
        else triggerRefs.current.delete(value);
      }}
      type="button"
      onClick={() => setActiveTab(value)}
      data-state={isActive ? 'active' : 'inactive'}
      className={cn(
        'relative z-10 inline-flex cursor-pointer items-center justify-center gap-2 whitespace-nowrap px-3 py-1.5 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-neutral-400 dark:focus-visible:ring-neutral-500 disabled:pointer-events-none disabled:opacity-50',
        isActive
          ? 'text-neutral-900 dark:text-neutral-100'
          : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100',
        className,
      )}
    >
      {children}
    </button>
  );
}

interface TabsContentProps {
  value: string;
  children: React.ReactNode;
  className?: string;
}

export function TabsContent({ value, children, className }: TabsContentProps) {
  const { activeTab } = useTabsContext();

  if (activeTab !== value) return null;

  return <div className={cn('mt-2 focus-visible:outline-none', className)}>{children}</div>;
}
