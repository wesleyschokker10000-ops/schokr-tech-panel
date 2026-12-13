import React from 'react';
import { cn } from '@/utils/cn';

export interface SpinnerProps {
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
  children?: React.ReactNode;
}

const sizeClasses = {
  sm: 'h-4 w-4',
  md: 'h-5 w-5',
  lg: 'h-7 w-7',
  xl: 'h-10 w-10',
} as const;

export function SpinnerSvg() {
  return (
    <svg viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" className="size-full">
      {/* Dot ring — slow reverse spin */}
      <g
        fill="currentColor"
        opacity="0.5"
        className="motion-safe:animate-spin motion-safe:origin-center"
        style={{ animationDuration: '12s', animationDirection: 'reverse' }}
      >
        <circle cx="8" cy="2.75" r="0.75" />
        <circle cx="13.25" cy="8" r="0.75" />
        <circle cx="2.75" cy="8" r="0.75" />
        <circle cx="4.29999" cy="4.29001" r="0.75" />
        <circle cx="11.7" cy="4.29001" r="0.75" />
        <circle cx="4.29999" cy="11.72" r="0.75" />
        <circle cx="11.7" cy="11.72" r="0.75" />
        <circle cx="8" cy="13.25" r="0.75" />
      </g>
      {/* Arc — forward spin */}
      <circle
        className="motion-safe:animate-spin motion-safe:origin-center"
        style={{ animationDuration: '1.4s' }}
        cx="8"
        cy="8"
        r="5.25"
        pathLength="360"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeDashoffset="100"
        strokeDasharray="90 270"
        strokeWidth="1.5"
      />
    </svg>
  );
}

export function Spinner({ size = 'md', className, children }: SpinnerProps) {
  const icon = (
    <span
      role="status"
      aria-label="Loading"
      className={cn('inline-flex shrink-0', sizeClasses[size], !children && className)}
    >
      <SpinnerSvg />
      <span className="sr-only">Loading</span>
    </span>
  );

  if (!children) return icon;

  return (
    <div className={cn('flex flex-col items-center justify-center gap-3', className)}>
      {icon}
      <div className="text-sm text-neutral-600 dark:text-neutral-400">{children}</div>
    </div>
  );
}

export default Spinner;
