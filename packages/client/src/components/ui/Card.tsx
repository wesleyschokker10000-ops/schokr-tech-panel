import React from 'react';
import { cn } from '@/utils/cn';

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {}
export interface CardHeaderProps extends React.HTMLAttributes<HTMLDivElement> {}
export interface CardTitleProps extends React.HTMLAttributes<HTMLHeadingElement> {}
export interface CardDescriptionProps extends React.HTMLAttributes<HTMLParagraphElement> {}
export interface CardContentProps extends React.HTMLAttributes<HTMLDivElement> {
  flush?: boolean;
}
export interface CardFooterProps extends React.HTMLAttributes<HTMLDivElement> {}

export function Card({ className, ...props }: CardProps) {
  return (
    <div
      data-card="true"
      className={cn(
        'rounded-lg border border-neutral-200 bg-white shadow-sm dark:border-0 dark:bg-neutral-700/50 dark:shadow-none',
        className,
      )}
      {...props}
    />
  );
}

export function CardHeader({ className, ...props }: CardHeaderProps) {
  return <div className={cn('px-5 pt-5 pb-3', className)} {...props} />;
}

export function CardTitle({ className, ...props }: CardTitleProps) {
  return (
    <h3
      className={cn('text-lg font-semibold text-neutral-900 dark:text-neutral-100 tracking-tight', className)}
      {...props}
    />
  );
}

export function CardDescription({ className, ...props }: CardDescriptionProps) {
  return <p className={cn('mt-1 text-sm text-neutral-700 dark:text-neutral-300', className)} {...props} />;
}

export function CardContent({ className, flush = false, ...props }: CardContentProps) {
  return <div className={cn(flush ? 'p-0' : 'px-5 pb-5 pt-2', className)} {...props} />;
}

export function CardFooter({ className, ...props }: CardFooterProps) {
  return <div className={cn('px-5 pb-5 pt-3', className)} {...props} />;
}

export default Card;
