import React from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/utils/cn';

export interface TooltipProps {
  children: React.ReactElement;
  content: React.ReactNode;
  placement?: 'top' | 'bottom' | 'left' | 'right';
  delay?: number;
  offset?: number;
  disabled?: boolean;
  className?: string;
}

/** Props the tooltip injects into (and reads back from) its trigger element. */
interface TooltipTriggerProps {
  ref?: React.Ref<HTMLElement>;
  onMouseEnter?: React.MouseEventHandler<HTMLElement>;
  onMouseLeave?: React.MouseEventHandler<HTMLElement>;
  onFocus?: React.FocusEventHandler<HTMLElement>;
  onBlur?: React.FocusEventHandler<HTMLElement>;
}

export function Tooltip({
  children,
  content,
  placement = 'top',
  delay = 500,
  offset = 8,
  disabled = false,
  className,
}: TooltipProps) {
  const [isVisible, setIsVisible] = React.useState(false);
  const [phase, setPhase] = React.useState<'idle' | 'in' | 'out'>('idle');
  const [position, setPosition] = React.useState({ x: 0, y: 0 });
  const timeoutRef = React.useRef<NodeJS.Timeout | null>(null);
  const animationTimeoutRef = React.useRef<NodeJS.Timeout | null>(null);
  const hideTimeoutRef = React.useRef<NodeJS.Timeout | null>(null);
  const childRef = React.useRef<HTMLElement>(null);

  const showTooltip = React.useCallback(() => {
    if (disabled || !content) return;

    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
    }

    timeoutRef.current = setTimeout(() => {
      if (childRef.current) {
        const rect = childRef.current.getBoundingClientRect();
        const scrollX = window.scrollX;
        const scrollY = window.scrollY;

        let x = 0;
        let y = 0;

        switch (placement) {
          case 'top':
            x = rect.left + scrollX + rect.width / 2;
            y = rect.top + scrollY - offset;
            break;
          case 'bottom':
            x = rect.left + scrollX + rect.width / 2;
            y = rect.bottom + scrollY + offset;
            break;
          case 'left':
            x = rect.left + scrollX - offset;
            y = rect.top + scrollY + rect.height / 2;
            break;
          case 'right':
            x = rect.right + scrollX + offset;
            y = rect.top + scrollY + rect.height / 2;
            break;
        }

        setPosition({ x, y });
        setIsVisible(true);
        setPhase('in');
        // Clear phase after animation duration
        if (animationTimeoutRef.current) clearTimeout(animationTimeoutRef.current);
        animationTimeoutRef.current = setTimeout(() => setPhase('idle'), 200);
      }
    }, delay);
  }, [disabled, content, placement, offset, delay]);

  const hideTooltip = React.useCallback(() => {
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }

    if (isVisible) {
      setPhase('out');
      if (hideTimeoutRef.current) clearTimeout(hideTimeoutRef.current);
      hideTimeoutRef.current = setTimeout(() => {
        setIsVisible(false);
        setPhase('idle');
      }, 150);
    }
  }, [isVisible]);

  React.useEffect(() => {
    return () => {
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
      }
      if (animationTimeoutRef.current) {
        clearTimeout(animationTimeoutRef.current);
      }
      if (hideTimeoutRef.current) {
        clearTimeout(hideTimeoutRef.current);
      }
    };
  }, []);

  // Boundary cast: `children` is an arbitrary ReactElement; we only interact
  // with the standard hover/focus handler props (and forward a ref).
  const child = children as React.ReactElement<TooltipTriggerProps>;
  const clonedChild = React.cloneElement(child, {
    ref: childRef,
    onMouseEnter: (e: React.MouseEvent<HTMLElement>) => {
      child.props?.onMouseEnter?.(e);
      showTooltip();
    },
    onMouseLeave: (e: React.MouseEvent<HTMLElement>) => {
      child.props?.onMouseLeave?.(e);
      hideTooltip();
    },
    onFocus: (e: React.FocusEvent<HTMLElement>) => {
      child.props?.onFocus?.(e);
      showTooltip();
    },
    onBlur: (e: React.FocusEvent<HTMLElement>) => {
      child.props?.onBlur?.(e);
      hideTooltip();
    },
  });

  const getTransformOrigin = () => {
    switch (placement) {
      case 'top':
        return 'bottom center';
      case 'bottom':
        return 'top center';
      case 'left':
        return 'right center';
      case 'right':
        return 'left center';
      default:
        return 'bottom center';
    }
  };

  const getTransform = () => {
    switch (placement) {
      case 'top':
        return 'translate(-50%, -100%)';
      case 'bottom':
        return 'translate(-50%, 0%)';
      case 'left':
        return 'translate(-100%, -50%)';
      case 'right':
        return 'translate(0%, -50%)';
      default:
        return 'translate(-50%, -100%)';
    }
  };

  // Provide a stable transform via CSS var used by keyframes to avoid a first-frame shift
  const tooltipStyle: React.CSSProperties & { '--tooltip-transform': string } = {
    left: position.x,
    top: position.y,
    '--tooltip-transform': getTransform(),
    transform: 'var(--tooltip-transform)',
    transformOrigin: getTransformOrigin(),
  };

  const tooltipElement =
    isVisible && content && typeof document !== 'undefined'
      ? createPortal(
          <div
            className={cn(
              'fixed z-[9999] pointer-events-none select-none',
              'px-2 py-1.5 text-xs font-medium',
              'bg-neutral-900 dark:bg-neutral-100',
              'text-white dark:text-neutral-900',
              'rounded-md shadow-lg border border-neutral-800 dark:border-neutral-200',
              'max-w-xs whitespace-nowrap',
              // Animations
              phase === 'out' && 'animate-tooltip-out',
              phase === 'in' && 'animate-tooltip-in',
              className,
            )}
            style={tooltipStyle}
            role="tooltip"
          >
            {content}
            {/* Arrow */}
            <div
              className={cn(
                'absolute w-2 h-2 rotate-45',
                'bg-neutral-900 dark:bg-neutral-100',
                'border-neutral-800 dark:border-neutral-200',
                placement === 'top' && 'top-full left-1/2 -translate-x-1/2 -translate-y-1/2 border-r border-b',
                placement === 'bottom' && 'bottom-full left-1/2 -translate-x-1/2 translate-y-1/2 border-l border-t',
                placement === 'left' && 'left-full top-1/2 -translate-x-1/2 -translate-y-1/2 border-t border-r',
                placement === 'right' && 'right-full top-1/2 translate-x-1/2 -translate-y-1/2 border-b border-l',
              )}
            />
          </div>,
          document.body,
        )
      : null;

  return (
    <>
      {clonedChild}
      {tooltipElement}
    </>
  );
}

export default Tooltip;
