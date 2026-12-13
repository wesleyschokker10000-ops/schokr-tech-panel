import { ValidatedForm, ValidatedInput as Input } from '@/components/ui/ValidatedInput';
import { creditAmountError } from '@/utils/formValidation';
import React from 'react';
import { Button } from '@/components/ui/Button';
import { Label } from '@/components/ui/Label';
import Modal, { ModalFooter } from '@/components/ui/Modal';
import { cn } from '@/utils/cn';
import { formatCredits } from '@/utils/format';
import type { Pocket } from './types';
export function TransferPocketModal({
  transferPocketOpen,
  setTransferPocketOpen,
  pocketTransferDirection,
  selectedPocket,
  transferPocket,
  balanceCents,
  pocketTransferring,
  pocketTransferAmount,
  setPocketTransferAmount,
}: {
  transferPocketOpen: boolean;
  setTransferPocketOpen: React.Dispatch<React.SetStateAction<boolean>>;
  pocketTransferDirection: 'to_pocket' | 'from_pocket';
  selectedPocket: Pocket | null;
  transferPocket: (e: React.FormEvent) => Promise<void>;
  balanceCents: number;
  pocketTransferring: boolean;
  pocketTransferAmount: string;
  setPocketTransferAmount: React.Dispatch<React.SetStateAction<string>>;
}) {
  return (
    <Modal
      open={transferPocketOpen}
      onClose={() => setTransferPocketOpen(false)}
      title={pocketTransferDirection === 'to_pocket' ? 'Add to Pocket' : 'Withdraw from Pocket'}
      subtitle={selectedPocket?.name || ''}
      footer={
        <ModalFooter>
          <Button
            type="button"
            variant="ghost"
            size="md"
            onClick={() => setTransferPocketOpen(false)}
            disabled={pocketTransferring}
            data-dialog-cancel="true"
          >
            Cancel
          </Button>
          <Button
            type="submit"
            size="md"
            disabled={
              pocketTransferring ||
              !!(
                pocketTransferDirection === 'from_pocket' &&
                selectedPocket?.type === 'staking' &&
                selectedPocket?.lockedUntil &&
                new Date(selectedPocket.lockedUntil) > new Date()
              )
            }
            isLoading={pocketTransferring}
          >
            {pocketTransferDirection === 'to_pocket' ? 'Add to Pocket' : 'Withdraw'}
          </Button>
        </ModalFooter>
      }
      form={<ValidatedForm onSubmit={transferPocket} />}
    >
      <div className="space-y-4">
        {(() => {
          const isLocked =
            selectedPocket?.type === 'staking' &&
            selectedPocket?.lockedUntil &&
            new Date(selectedPocket.lockedUntil) > new Date();
          return (
            isLocked &&
            pocketTransferDirection === 'from_pocket' && (
              <div className="rounded-lg bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 p-4">
                <div className="flex items-start gap-2">
                  <svg
                    className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z"
                    />
                  </svg>
                  <div className="flex-1">
                    <p className="text-sm font-semibold text-amber-900 dark:text-amber-200 mb-1">Staking is locked</p>
                    <p className="text-xs text-amber-700 dark:text-amber-300">
                      Withdrawals are not available until{' '}
                      {selectedPocket.lockedUntil
                        ? new Date(selectedPocket.lockedUntil).toLocaleDateString()
                        : 'the lock period ends'}
                      .
                    </p>
                  </div>
                </div>
              </div>
            )
          );
        })()}
        <div className="rounded-lg bg-neutral-50 dark:bg-neutral-800 p-4">
          <div className="flex items-center justify-between mb-1">
            <span className="text-sm text-neutral-600 dark:text-neutral-400">Main wallet</span>
            <span className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
              {formatCredits(balanceCents, {
                suffix: true,
              })}
            </span>
          </div>
          <div className="flex items-center justify-center my-2">
            <svg
              className={cn('w-5 h-5 text-neutral-400', pocketTransferDirection === 'from_pocket' && 'rotate-180')}
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 14l-7 7m0 0l-7-7m7 7V3" />
            </svg>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-sm text-neutral-600 dark:text-neutral-400">{selectedPocket?.name}</span>
            <span className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
              {formatCredits(selectedPocket?.balanceCents || 0, {
                suffix: true,
              })}
            </span>
          </div>
        </div>
        <div>
          <Label htmlFor="pocket-transfer-amount">Amount (credits)</Label>
          <Input
            type="text"
            inputMode="decimal"
            pattern="[0-9]+([.,][0-9]{1,2})?"
            disabled={pocketTransferring}
            id="pocket-transfer-amount"
            validate={(value) =>
              creditAmountError(
                value,
                pocketTransferDirection === 'to_pocket' ? balanceCents : (selectedPocket?.balanceCents ?? 0),
              )
            }
            value={pocketTransferAmount}
            onChange={(e) => setPocketTransferAmount(e.target.value)}
            placeholder="0"
            required
          />
        </div>
      </div>
    </Modal>
  );
}
