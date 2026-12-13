import { LoadingCards } from '@/components/ui/Skeleton';
import React from 'react';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { TabsContent } from '@/components/ui/Tabs';
import { cn } from '@/utils/cn';
import { formatCredits } from '@/utils/format';
import type { Pocket } from './types';

export function StakingTab({
  pocketsLoading,
  stakingPockets,
  setPocketType,
  setCreatePocketOpen,
  setSelectedPocket,
  setPocketTransferDirection,
  setTransferPocketOpen,
  deletePocket,
}: {
  pocketsLoading: boolean;
  stakingPockets: Pocket[];
  setPocketType: React.Dispatch<React.SetStateAction<'regular' | 'savings' | 'staking'>>;
  setCreatePocketOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setSelectedPocket: React.Dispatch<React.SetStateAction<Pocket | null>>;
  setPocketTransferDirection: React.Dispatch<React.SetStateAction<'to_pocket' | 'from_pocket'>>;
  setTransferPocketOpen: React.Dispatch<React.SetStateAction<boolean>>;
  deletePocket: (pocket: Pocket) => Promise<void>;
}) {
  return (
    <TabsContent value="staking" className="mt-0">
      <div className="space-y-4">
        {pocketsLoading && !stakingPockets.length ? (
          <LoadingCards label="Loading staking…" />
        ) : stakingPockets.length === 0 ? (
          <EmptyState
            title="No staking yet"
            description="Lock credits for 7-90 days and earn up to 3% daily interest"
            icon={
              <svg className="w-8 h-8 text-neutral-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z"
                />
              </svg>
            }
          >
            <Button
              onClick={() => {
                setPocketType('staking');
                setCreatePocketOpen(true);
              }}
              size="md"
            >
              Create staking
            </Button>
          </EmptyState>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {stakingPockets.map((pocket) => {
              const isLocked = pocket.lockedUntil && new Date(pocket.lockedUntil) > new Date();
              return (
                <div
                  key={pocket.id}
                  className="group relative rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-800 p-6 transition-all"
                >
                  {isLocked && (
                    <div className="absolute -top-2 -right-2 w-8 h-8 rounded-full bg-neutral-700 dark:bg-neutral-600 flex items-center justify-center shadow-md">
                      <svg className="w-4 h-4 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2}
                          d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z"
                        />
                      </svg>
                    </div>
                  )}
                  <div className="absolute top-4 right-4 flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                    <button
                      onClick={() => {
                        setSelectedPocket(pocket);
                        setPocketTransferDirection('to_pocket');
                        setTransferPocketOpen(true);
                      }}
                      className="p-1.5 rounded-lg bg-neutral-100 dark:bg-neutral-700 hover:bg-neutral-200 dark:hover:bg-neutral-600 transition-colors"
                      title="Add to stake"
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
                      disabled={!!isLocked}
                      className={cn(
                        'p-1.5 rounded-lg transition-colors',
                        isLocked
                          ? 'bg-neutral-100 dark:bg-neutral-700 opacity-50 cursor-not-allowed'
                          : 'bg-neutral-100 dark:bg-neutral-700 hover:bg-neutral-200 dark:hover:bg-neutral-600',
                      )}
                      title={
                        isLocked
                          ? 'Locked until ' + new Date(pocket.lockedUntil!).toLocaleDateString()
                          : 'Withdraw stake'
                      }
                    >
                      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M20 12H4" />
                      </svg>
                    </button>
                    {(() => {
                      const canDelete =
                        pocket.balanceCents === 0 &&
                        (!pocket.lockedUntil || new Date(pocket.lockedUntil) <= new Date());
                      return (
                        canDelete && (
                          <button
                            onClick={() => deletePocket(pocket)}
                            className="p-1.5 rounded-lg bg-red-100 dark:bg-red-900/20 hover:bg-red-200 dark:hover:bg-red-900/40 text-red-600 transition-colors"
                            title="Delete stake"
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
                        )
                      );
                    })()}
                  </div>
                  <div className="mb-4">
                    <div className="flex items-center gap-2 mb-3">
                      <span className="px-2 py-0.5 rounded-lg bg-neutral-100 dark:bg-neutral-700 text-neutral-700 dark:text-neutral-300 text-xs font-semibold">
                        {pocket.stakingDurationDays} days
                      </span>
                    </div>
                    <h3 className="text-base font-semibold text-neutral-900 dark:text-neutral-100 truncate mb-1">
                      {pocket.name}
                    </h3>
                    <p className="text-xs text-neutral-500 dark:text-neutral-400">
                      {(pocket.interestRatePerDay * 100).toFixed(1)}% per day
                    </p>
                    {isLocked && pocket.lockedUntil && (
                      <div className="mt-2 flex items-center gap-1 text-xs text-neutral-600 dark:text-neutral-400 font-medium">
                        <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth={2}
                            d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z"
                          />
                        </svg>
                        Locked until {new Date(pocket.lockedUntil).toLocaleDateString()}
                      </div>
                    )}
                  </div>
                  <div className="text-2xl font-bold text-neutral-900 dark:text-neutral-100">
                    {formatCredits(pocket.balanceCents, { suffix: true })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </TabsContent>
  );
}
