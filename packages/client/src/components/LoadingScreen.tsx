import React from 'react';
import Spinner from './ui/Spinner';

interface LoadingScreenProps {
  progress: number; // 0-100
}

export const LoadingScreen: React.FC<LoadingScreenProps> = () => {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-50 dark:bg-neutral-900">
      <div className="w-full max-w-sm px-8 flex justify-center">
        <div className="space-y-6">
          <div className="flex justify-center">
            <Spinner size="lg" className="text-neutral-900 dark:text-neutral-100" />
          </div>
        </div>
      </div>
    </div>
  );
};
