import React, { forwardRef, useEffect, useMemo, useRef, useState } from 'react';
import { cn } from '@/utils/cn';
import { SpinnerSvg } from '@/components/ui/Spinner';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  isLoading?: boolean;
  busyText?: string;
  variant?: 'primary' | 'secondary' | 'destructive' | 'ghost' | 'link';
  size?: 'sm' | 'md' | 'lg';
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
}

const variantClasses: Record<NonNullable<ButtonProps['variant']>, string> = {
  primary: 'font-semibold bg-brand text-white hover:bg-brand-hover disabled:opacity-60',
  secondary:
    'outline-none font-semibold bg-neutral-100 dark:bg-neutral-800 outline-transparent text-neutral-900 dark:text-neutral-100 hover:bg-neutral-300 dark:hover:bg-neutral-700 disabled:opacity-60',
  destructive:
    'outline-none font-semibold bg-red-500 dark:bg-red-600 text-white hover:bg-red-600 dark:hover:bg-red-700 disabled:opacity-60',
  ghost:
    'font-semibold bg-transparent outline-none text-neutral-500 dark:text-neutral-400 hover:bg-neutral-100/80 dark:hover:bg-neutral-700 hover:text-neutral-900 dark:hover:text-neutral-100 disabled:opacity-60',
  link: 'font-semibold bg-transparent text-blue-600 dark:text-blue-400 underline underline-offset-2 disabled:opacity-60',
};

const sizeClasses: Record<NonNullable<ButtonProps['size']>, string> = {
  sm: 'text-sm px-1.5 py-1.25',
  md: 'text-sm px-3 py-1.25',
  lg: 'text-base px-4 py-2.25',
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    isLoading = false,
    busyText = 'Loading…',
    disabled,
    children,
    variant = 'primary',
    size = 'md',
    leftIcon,
    rightIcon,
    className,
    ...rest
  },
  ref,
) {
  // Enforce a minimum spinner visibility of 500ms to avoid flicker
  const [isSpinnerVisible, setIsSpinnerVisible] = useState<boolean>(isLoading);
  const loadingStartAtRef = useRef<number | null>(isLoading ? Date.now() : null);

  useEffect(() => {
    if (isLoading) {
      setIsSpinnerVisible(true);
      loadingStartAtRef.current = Date.now();
      return;
    }

    const startedAt = loadingStartAtRef.current;
    const elapsedMs = startedAt ? Date.now() - startedAt : Infinity;
    const remainingMs = Math.max(0, 500 - elapsedMs);

    const timeoutId = window.setTimeout(() => {
      setIsSpinnerVisible(false);
      loadingStartAtRef.current = null;
    }, remainingMs);

    return () => window.clearTimeout(timeoutId);
  }, [isLoading]);

  const classes = cn(
    'transition-all outline-none focus-ring rounded-md cursor-pointer tracking-tight inline-flex items-center justify-center whitespace-nowrap gap-1.5',
    variantClasses[variant],
    sizeClasses[size],
    className,
  );

  const spinnerSizeClasses = useMemo(() => {
    switch (size) {
      case 'sm':
        return 'h-4 w-4';
      case 'lg':
        return 'h-5 w-5';
      default:
        return 'h-4 w-4';
    }
  }, [size]);

  return (
    <button className={classes} ref={ref} disabled={!!disabled || isLoading} aria-busy={isSpinnerVisible} {...rest}>
      <span className="relative inline-flex items-center justify-center">
        {/* Content */}
        <span
          className={cn(
            'flex items-center justify-center gap-2 transition duration-200 ease-out will-change-transform',
            isSpinnerVisible ? 'opacity-0 blur-[2px] scale-95' : 'opacity-100 blur-0 scale-100',
          )}
          aria-hidden={isSpinnerVisible}
        >
          {leftIcon && <span className="inline-flex items-center justify-center flex-shrink-0">{leftIcon}</span>}
          {children && <span className="inline-flex items-center">{children}</span>}
          {rightIcon && <span className="inline-flex items-center justify-center flex-shrink-0">{rightIcon}</span>}
        </span>

        {/* Spinner overlay */}
        <span
          className={cn(
            'absolute inset-0 flex items-center justify-center transition duration-200 ease-out',
            isSpinnerVisible ? 'opacity-100 blur-0 scale-100' : 'opacity-0 blur-[2px] scale-95 pointer-events-none',
          )}
          role="status"
          aria-live="polite"
        >
          <span className={cn('inline-flex shrink-0', spinnerSizeClasses)}>
            <SpinnerSvg />
          </span>
          <span className="sr-only">{busyText || 'Loading'}</span>
        </span>
      </span>
    </button>
  );
});

export default Button;
