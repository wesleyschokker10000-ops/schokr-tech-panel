import { WizardFormData } from './types';

interface StageReviewProps {
  formData: WizardFormData;
  selectedEgg: { eggId: number; name: string; dockerImage: string } | undefined;
  selectedLocation: { slug: string; name: string } | undefined;
}

export function StageReview({ formData, selectedEgg, selectedLocation }: StageReviewProps) {
  return (
    <div className="space-y-6">
      <div className="rounded-lg border border-neutral-200 bg-neutral-50 p-8 space-y-4 dark:border-neutral-800 dark:bg-neutral-900/50">
        <div>
          <div className="text-sm font-medium text-neutral-500 dark:text-neutral-400 mb-1">Server name</div>
          <div className="text-base font-semibold text-neutral-900 dark:text-neutral-100">{formData.name || '—'}</div>
        </div>

        <div>
          <div className="text-sm font-medium text-neutral-500 dark:text-neutral-400 mb-1">Software</div>
          <div className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
            {selectedEgg ? `${selectedEgg.name} (${selectedEgg.dockerImage})` : '—'}
          </div>
        </div>

        <div>
          <div className="text-sm font-medium text-neutral-500 dark:text-neutral-400 mb-1">Location</div>
          <div className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
            {selectedLocation?.name || '—'}
          </div>
        </div>

        <div className="grid grid-cols-3 gap-4 pt-4 mt-4 border-t border-neutral-200 dark:border-neutral-800">
          <div>
            <div className="text-sm font-medium text-neutral-500 dark:text-neutral-400 mb-1">Memory</div>
            <div className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
              {formData.memoryMb ? `${formData.memoryMb} MiB` : '—'}
            </div>
          </div>
          <div>
            <div className="text-sm font-medium text-neutral-500 dark:text-neutral-400 mb-1">Disk</div>
            <div className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
              {formData.diskMb ? `${formData.diskMb} MiB` : '—'}
            </div>
          </div>
          <div>
            <div className="text-sm font-medium text-neutral-500 dark:text-neutral-400 mb-1">CPU</div>
            <div className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
              {formData.cpuPercent ? `${formData.cpuPercent}%` : '—'}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
