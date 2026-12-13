import { LoadingCards } from '@/components/ui/Skeleton';
import React from 'react';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { TabsContent } from '@/components/ui/Tabs';
import { formatCredits } from '@/utils/format';
import type { Pocket } from './types';

export function SavingsTab({
  pocketsLoading,
  savingsPockets,
  setPocketType,
  setCreatePocketOpen,
  setSelectedPocket,
  setPocketTransferDirection,
  setTransferPocketOpen,
  deletePocket,
}: {
  pocketsLoading: boolean;
  savingsPockets: Pocket[];
  setPocketType: React.Dispatch<React.SetStateAction<'regular' | 'savings' | 'staking'>>;
  setCreatePocketOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setSelectedPocket: React.Dispatch<React.SetStateAction<Pocket | null>>;
  setPocketTransferDirection: React.Dispatch<React.SetStateAction<'to_pocket' | 'from_pocket'>>;
  setTransferPocketOpen: React.Dispatch<React.SetStateAction<boolean>>;
  deletePocket: (pocket: Pocket) => Promise<void>;
}) {
  return (
    <TabsContent value="savings" className="mt-0">
      <div className="space-y-4">
        {pocketsLoading && !savingsPockets.length ? (
          <LoadingCards label="Loading savings…" />
        ) : savingsPockets.length === 0 ? (
          <EmptyState
            title="No savings yet"
            description="Start earning 0.1% daily interest with flexible withdrawals"
            icon={
              <svg className="w-8 h-8 text-neutral-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                />
              </svg>
            }
          >
            <Button
              onClick={() => {
                setPocketType('savings');
                setCreatePocketOpen(true);
              }}
              size="md"
            >
              Create savings
            </Button>
          </EmptyState>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {savingsPockets.map((pocket) => (
              <div
                key={pocket.id}
                className="group relative rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-800 p-6 transition-all"
              >
                <div className="absolute top-4 right-4 flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                  <button
                    onClick={() => {
                      setSelectedPocket(pocket);
                      setPocketTransferDirection('to_pocket');
                      setTransferPocketOpen(true);
                    }}
                    className="p-1.5 rounded-lg bg-neutral-100 dark:bg-neutral-700 hover:bg-neutral-200 dark:hover:bg-neutral-600 transition-colors"
                    title="Add to savings"
                  >
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                    </svg>
                  </button>
                  <button
                    onClick={() => {
                      setSelectedPocket(pocket);
                      setPocketTransferDirection('from_pocket');
                      setTransferPocketOpen(true);
                    }}
                    className="p-1.5 rounded-lg bg-neutral-100 dark:bg-neutral-700 hover:bg-neutral-200 dark:hover:bg-neutral-600 transition-colors"
                    title="Withdraw from savings"
                  >
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M20 12H4" />
                    </svg>
                  </button>
                  {pocket.balanceCents === 0 && (
                    <button
                      onClick={() => deletePocket(pocket)}
                      className="p-1.5 rounded-lg bg-red-100 dark:bg-red-900/20 hover:bg-red-200 dark:hover:bg-red-900/40 text-red-600 transition-colors"
                      title="Delete savings"
                    >
                      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2}
                          d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                        />
                      </svg>
                    </button>
                  )}
                </div>
                <div className="mb-4">
                  <h3 className="text-base font-semibold text-neutral-900 dark:text-neutral-100 truncate mb-1">
                    {pocket.name}
                  </h3>
                  <p className="text-xs text-neutral-500 dark:text-neutral-400">0.1% per day</p>
                </div>
                <div className="text-2xl font-bold text-neutral-900 dark:text-neutral-100">
                  {formatCredits(pocket.balanceCents, { suffix: true })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </TabsContent>
  );
}
