import { LoadingCards } from '@/components/ui/Skeleton';
import React from 'react';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { TabsContent } from '@/components/ui/Tabs';
import { cn } from '@/utils/cn';
import { formatCredits } from '@/utils/format';
import type { Pocket } from './types';

export function PocketsTab({
  pocketsLoading,
  regularPockets,
  setPocketType,
  setCreatePocketOpen,
  setSelectedPocket,
  setPocketTransferDirection,
  setTransferPocketOpen,
  deletePocket,
}: {
  pocketsLoading: boolean;
  regularPockets: Pocket[];
  setPocketType: React.Dispatch<React.SetStateAction<'regular' | 'savings' | 'staking'>>;
  setCreatePocketOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setSelectedPocket: React.Dispatch<React.SetStateAction<Pocket | null>>;
  setPocketTransferDirection: React.Dispatch<React.SetStateAction<'to_pocket' | 'from_pocket'>>;
  setTransferPocketOpen: React.Dispatch<React.SetStateAction<boolean>>;
  deletePocket: (pocket: Pocket) => Promise<void>;
}) {
  return (
    <TabsContent value="pockets" className="mt-0">
      <div className="space-y-4">
        {pocketsLoading && !regularPockets.length ? (
          <LoadingCards label="Loading pockets…" />
        ) : regularPockets.length === 0 ? (
          <EmptyState
            title="No pockets yet"
            description="Create pockets to organize your credits for different goals"
            icon={
              <svg className="w-8 h-8 text-neutral-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4"
                />
              </svg>
            }
          >
            <Button
              onClick={() => {
                setPocketType('regular');
                setCreatePocketOpen(true);
              }}
              size="md"
            >
              Create your first pocket
            </Button>
          </EmptyState>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {regularPockets.map((pocket) => (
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
                    title="Transfer to pocket"
                  >
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                    </svg>
                  </button>
                  {(() => {
                    const isLocked =
                      pocket.type === 'staking' && pocket.lockedUntil && new Date(pocket.lockedUntil) > new Date();
                    return (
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
                            : 'Withdraw from pocket'
                        }
                      >
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M20 12H4" />
                        </svg>
                      </button>
                    );
                  })()}
                  {pocket.balanceCents === 0 && (
                    <button
                      onClick={() => deletePocket(pocket)}
                      className="p-1.5 rounded-lg bg-red-100 dark:bg-red-900/20 hover:bg-red-200 dark:hover:bg-red-900/40 text-red-600 transition-colors"
                      title="Delete pocket"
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
                  <div
                    className="inline-flex items-center justify-center w-10 h-10 rounded-lg mb-3"
                    style={{ backgroundColor: pocket.color + '20' }}
                  >
                    <div className="w-5 h-5 rounded-full" style={{ backgroundColor: pocket.color }} />
                  </div>
                  <h3 className="text-base font-semibold text-neutral-900 dark:text-neutral-100 truncate">
                    {pocket.name}
                  </h3>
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
