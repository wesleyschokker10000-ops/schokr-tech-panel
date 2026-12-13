import { useBonusRitual } from '@/components/halloween/useBonusRitual';
import { HiddenPumpkin } from '@/components/halloween/HiddenPumpkin';
import { ValidatedForm, ValidatedInput as Input } from '@/components/ui/ValidatedInput';
import React from 'react';
import { Button } from '@/components/ui/Button';
import { Label } from '@/components/ui/Label';
import Modal, { ModalFooter } from '@/components/ui/Modal';
import { cn } from '@/utils/cn';
export function CreatePocketModal({
  createPocketOpen,
  setCreatePocketOpen,
  pocketType,
  createPocket,
  pocketCreating,
  pocketName,
  setPocketName,
  stakingDuration,
  setStakingDuration,
  pocketColor,
  setPocketColor,
}: {
  createPocketOpen: boolean;
  setCreatePocketOpen: React.Dispatch<React.SetStateAction<boolean>>;
  pocketType: 'regular' | 'savings' | 'staking';
  createPocket: (e: React.FormEvent) => Promise<void>;
  pocketCreating: boolean;
  pocketName: string;
  setPocketName: React.Dispatch<React.SetStateAction<string>>;
  stakingDuration: number;
  setStakingDuration: React.Dispatch<React.SetStateAction<number>>;
  pocketColor: string;
  setPocketColor: React.Dispatch<React.SetStateAction<string>>;
}) {
  const ritual = useBonusRitual('bonus-vault');
  return (
    <Modal
      open={createPocketOpen}
      onClose={() => setCreatePocketOpen(false)}
      title={`Create ${pocketType === 'regular' ? 'Pocket' : pocketType === 'savings' ? 'Savings' : 'Staking'}`}
      subtitle={
        pocketType === 'savings'
          ? 'Earn 0.1% daily • Withdraw anytime'
          : pocketType === 'staking'
            ? 'High rewards • Credits locked for duration'
            : 'Organize your credits'
      }
      footer={
        <ModalFooter>
          <Button
            type="button"
            variant="ghost"
            size="md"
            onClick={() => setCreatePocketOpen(false)}
            disabled={pocketCreating}
            data-dialog-cancel="true"
          >
            Cancel
          </Button>
          <Button type="submit" size="md" disabled={pocketCreating} isLoading={pocketCreating}>
            Create
          </Button>
        </ModalFooter>
      }
      form={<ValidatedForm onSubmit={createPocket} />}
    >
      <div className="space-y-4">
        <div>
          <Label htmlFor="pocket-name">
            {pocketType === 'regular' ? 'Pocket Name' : pocketType === 'savings' ? 'Savings Name' : 'Stake Name'}
          </Label>
          <Input
            id="pocket-name"
            disabled={pocketCreating}
            value={pocketName}
            onChange={(e) => {
              setPocketName(e.target.value);
              if (pocketType === 'staking' && e.target.value.trim().toLowerCase() === 'copper point') ritual('seal');
            }}
            placeholder="e.g., My Savings, Emergency Fund"
            required
            maxLength={32}
          />
        </div>
        {pocketType === 'staking' && (
          <>
            <div className="rounded-lg bg-neutral-50 dark:bg-neutral-800 p-3 text-xs text-neutral-600 dark:text-neutral-400">
              ⚠️ Credits will be locked and cannot be withdrawn until the duration ends
            </div>
            <div>
              <Label>Lock duration</Label>
              <div className="grid grid-cols-3 gap-2 mt-1">
                <button
                  type="button"
                  onClick={() => {
                    setStakingDuration(7);
                    ritual('days:7');
                  }}
                  disabled={pocketCreating}
                  className={cn(
                    'p-3 rounded-lg border-2 transition-all text-center',
                    stakingDuration === 7
                      ? 'border-neutral-400 dark:border-neutral-600 bg-neutral-100 dark:bg-neutral-800'
                      : 'border-neutral-200 dark:border-neutral-700',
                  )}
                >
                  <div className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">7 Days</div>
                  <div className="text-xs text-neutral-500 dark:text-neutral-400">1% / day</div>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setStakingDuration(30);
                    ritual('days:30');
                  }}
                  disabled={pocketCreating}
                  className={cn(
                    'p-3 rounded-lg border-2 transition-all text-center',
                    stakingDuration === 30
                      ? 'border-neutral-400 dark:border-neutral-600 bg-neutral-100 dark:bg-neutral-800'
                      : 'border-neutral-200 dark:border-neutral-700',
                  )}
                >
                  <div className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">30 Days</div>
                  <div className="text-xs text-neutral-500 dark:text-neutral-400">2% / day</div>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setStakingDuration(90);
                    ritual('days:90');
                  }}
                  disabled={pocketCreating}
                  className={cn(
                    'p-3 rounded-lg border-2 transition-all text-center',
                    stakingDuration === 90
                      ? 'border-neutral-400 dark:border-neutral-600 bg-neutral-100 dark:bg-neutral-800'
                      : 'border-neutral-200 dark:border-neutral-700',
                  )}
                >
                  <div className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">90 Days</div>
                  <div className="text-xs text-neutral-500 dark:text-neutral-400">3% / day</div>
                </button>
              </div>
            </div>
          </>
        )}
        {pocketType === 'regular' && (
          <div>
            <Label>Color</Label>
            <div className="flex gap-2 flex-wrap">
              {['#3b82f6', '#8b5cf6', '#ec4899', '#ef4444', '#f59e0b', '#10b981', '#06b6d4', '#6366f1'].map((color) => (
                <button
                  key={color}
                  type="button"
                  onClick={() => setPocketColor(color)}
                  className={cn(
                    'w-10 h-10 rounded-lg transition-all',
                    pocketColor === color
                      ? 'ring-2 ring-offset-2 ring-neutral-400 dark:ring-offset-neutral-900 scale-110'
                      : 'hover:scale-105',
                  )}
                  style={{
                    backgroundColor: color,
                  }}
                  disabled={pocketCreating}
                />
              ))}
            </div>
          </div>
        )}

        {pocketType === 'staking' && <HiddenPumpkin id="bonus-vault" className="ml-auto flex" />}
        {pocketType === 'regular' && <HiddenPumpkin id="whisper" className="ml-auto flex" />}
      </div>
    </Modal>
  );
}
