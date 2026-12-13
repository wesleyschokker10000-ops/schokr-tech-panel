import { ChevronLeftIcon, ChevronRightIcon } from '@heroicons/react/24/outline';
import { Button } from '@/components/ui/Button';
import { STAGES } from './types';

interface WizardNavigationProps {
  currentStage: number;
  isSubmitting: boolean;
  isCheckingResources?: boolean;
  canProceed: () => boolean;
  onClose: () => void;
  handleBack: () => void;
  handleNext: () => void;
  handleSubmit: () => Promise<void>;
}

export function WizardNavigation({
  currentStage,
  isSubmitting,
  isCheckingResources = false,
  canProceed,
  onClose,
  handleBack,
  handleNext,
  handleSubmit,
}: WizardNavigationProps) {
  return (
    <div className="flex items-center justify-between">
      <Button
        type="button"
        variant="ghost"
        onClick={currentStage === 1 ? onClose : handleBack}
        disabled={isSubmitting || isCheckingResources}
        leftIcon={<ChevronLeftIcon className="w-4 h-4" />}
      >
        {currentStage === 1 ? 'Cancel' : 'Back'}
      </Button>

      {currentStage < STAGES.length ? (
        <Button
          type="button"
          onClick={handleNext}
          disabled={!canProceed() || isSubmitting || isCheckingResources}
          isLoading={isCheckingResources}
          busyText="Checking available resources…"
          rightIcon={<ChevronRightIcon className="w-4 h-4" />}
        >
          Next
        </Button>
      ) : (
        <Button
          type="button"
          onClick={handleSubmit}
          isLoading={isSubmitting || isCheckingResources}
          disabled={!canProceed() || isSubmitting || isCheckingResources}
        >
          Create server
        </Button>
      )}
    </div>
  );
}
