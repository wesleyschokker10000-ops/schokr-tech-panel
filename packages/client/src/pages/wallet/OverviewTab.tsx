import { Skeleton } from '@/components/ui/Skeleton';
import React from 'react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { TabsContent } from '@/components/ui/Tabs';
import { formatCredits } from '@/utils/format';
import type { WalletTransaction } from '@/api/client';
import { TransactionList } from './TransactionList';

export function OverviewTab({
  loading,
  balanceCents,
  paymentsEnabled,
  canTransfer,
  selectedTenantId,
  setTransferOpen,
  txLoading,
  transactions,
  txTotal,
  pageSize,
  txPage,
  totalPages,
  loadTx,
}: {
  loading: boolean;
  balanceCents: number;
  paymentsEnabled: boolean;
  canTransfer: boolean;
  selectedTenantId: string | null;
  setTransferOpen: React.Dispatch<React.SetStateAction<boolean>>;
  txLoading: boolean;
  transactions: WalletTransaction[];
  txTotal: number;
  pageSize: number;
  txPage: number;
  totalPages: number;
  loadTx: (page?: number) => Promise<void>;
}) {
  return (
    <TabsContent value="overview" className="mt-0">
      <div className="max-w-3xl space-y-4">
        <Card>
          <div className="flex items-start justify-between gap-4 px-5 py-5">
            <div className="min-w-0">
              <p className="text-[13px] font-medium text-neutral-500 dark:text-neutral-400">Available balance</p>
              <div className="mt-2 flex items-baseline gap-2">
                {loading ? (
                  <div role="status" aria-label="Loading balance" aria-busy="true">
                    <Skeleton className="h-10 w-40" />
                  </div>
                ) : (
                  <>
                    <span className="text-4xl font-semibold leading-none tracking-tight tabular-nums text-neutral-900 dark:text-neutral-50">
                      {formatCredits(balanceCents)}
                    </span>
                    <span className="text-sm font-medium text-neutral-500 dark:text-neutral-400">credits</span>
                  </>
                )}
              </div>
              {!canTransfer ? (
                <p className="mt-2 text-xs text-neutral-500">This wallet is read-only for your role.</p>
              ) : null}
              {!paymentsEnabled ? (
                <p className="mt-3 text-xs text-neutral-500 dark:text-neutral-400">
                  Payments are disabled. Enable them in Settings to send or receive transfers.
                </p>
              ) : null}
            </div>
            <Button
              onClick={() => setTransferOpen(true)}
              disabled={!selectedTenantId || !paymentsEnabled || !canTransfer}
              size="md"
            >
              Transfer
            </Button>
          </div>
        </Card>

        <TransactionList
          txLoading={txLoading}
          transactions={transactions}
          txTotal={txTotal}
          pageSize={pageSize}
          txPage={txPage}
          totalPages={totalPages}
          loadTx={loadTx}
        />
      </div>
    </TabsContent>
  );
}
