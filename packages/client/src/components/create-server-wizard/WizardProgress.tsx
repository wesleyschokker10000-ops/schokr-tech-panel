import React from 'react';
import { cn } from '@/utils/cn';
import { STAGES } from './types';

interface WizardProgressProps {
  currentStage: number;
}

export function WizardProgress({ currentStage }: WizardProgressProps) {
  return (
    <div className="mb-8">
      <div className="flex items-start gap-0">
        {STAGES.map((stage) => {
          const isActive = currentStage === stage.id;
          const isCompleted = currentStage > stage.id;

          return (
            <React.Fragment key={stage.id}>
              <div className="flex-1 flex flex-col">
                <div
                  className={cn(
                    'h-1 mb-3 transition-colors',
                    isActive || isCompleted ? 'bg-neutral-900 dark:bg-white' : 'bg-neutral-300 dark:bg-neutral-700',
                  )}
                />
                <div className="space-y-1">
                  <div
                    className={cn(
                      'text-xs font-medium transition-colors',
                      isActive || isCompleted
                        ? 'text-neutral-900 dark:text-white'
                        : 'text-neutral-400 dark:text-neutral-500',
                    )}
                  >
                    Step {stage.id}
                  </div>
                  <div className="text-sm font-medium text-neutral-900 dark:text-neutral-100">{stage.title}</div>
                </div>
              </div>
            </React.Fragment>
          );
        })}
      </div>
    </div>
  );
}
