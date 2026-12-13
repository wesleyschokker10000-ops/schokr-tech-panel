import React from 'react';
import { useApp } from '@/providers/AppProvider';
import { cn } from '@/utils/cn';
import { ExclamationTriangleIcon } from '@heroicons/react/24/outline';

export const DeveloperModeBanner: React.FC = () => {
  const { config } = useApp();
  if (!config.developer) return null;

  return (
    <div className={cn('fixed inset-x-0 bottom-0 z-[90]', 'pointer-events-none')} role="alert" aria-live="assertive">
      <div className="mx-auto w-[620px] max-w-[98vw] px-3 pb-3">
        <div
          className={cn(
            'relative overflow-hidden rounded-lg ring-1 ring-white/20 shadow-xl',
            'pointer-events-auto',
            'bg-red-700/90 text-white backdrop-blur-2xl backdrop-saturate-150',
          )}
        >
          <div className="pointer-events-none absolute inset-0 bg-white/5 [mask-image:radial-gradient(120%_60%_at_50%_-20%,black,transparent)]" />
          <div className="relative z-10 flex items-start gap-3 px-4 py-3">
            <div className="mt-0.5 shrink-0 text-white/95">
              <ExclamationTriangleIcon className="size-5" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-semibold leading-tight">Developer mode is enabled</div>
              <div className="text-xs/5 font-medium text-white/70">
                You are running this instance in developer mode. This should not be used in production.
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
