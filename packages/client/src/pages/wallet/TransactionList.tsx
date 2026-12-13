import { LoadingList } from '@/components/ui/Skeleton';
import { EmptyState } from '@/components/ui/EmptyState';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { cn } from '@/utils/cn';
import { formatCredits } from '@/utils/format';
import type { WalletTransaction } from '@/api/client';
import { ArrowDownLeftIcon, ArrowUpRightIcon } from '@heroicons/react/24/outline';

function dayKey(iso: string) {
  const d = new Date(iso);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function dayLabel(iso: string) {
  const d = new Date(iso);
  const now = new Date();
  const start = (value: Date) => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
  const diffDays = Math.round((start(now) - start(d)) / 86_400_000);
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  return d.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric',
  });
}

function groupByDay(transactions: WalletTransaction[]) {
  const groups: { key: string; label: string; items: WalletTransaction[] }[] = [];
  for (const transaction of transactions) {
    const key = dayKey(transaction.createdAt);
    const last = groups[groups.length - 1];
    if (last?.key === key) last.items.push(transaction);
    else groups.push({ key, label: dayLabel(transaction.createdAt), items: [transaction] });
  }
  return groups;
}

function partyLabel(transaction: WalletTransaction) {
  if (transaction.counterpartyHandle) return `@${transaction.counterpartyHandle}`;
  return null;
}

function transactionTitle(transaction: WalletTransaction, isCredit: boolean) {
  if (transaction.description) return transaction.description;
  const party = partyLabel(transaction);
  if (transaction.type === 'pocket_transfer') return isCredit ? 'From pocket' : 'To pocket';
  if (transaction.type === 'adjustment') return isCredit ? 'Credit adjustment' : 'Debit adjustment';
  if (party) return isCredit ? `From ${party}` : `To ${party}`;
  return isCredit ? 'Credit' : 'Debit';
}

function transactionMeta(transaction: WalletTransaction) {
  const kind =
    transaction.type === 'pocket_transfer' ? 'Pocket' : transaction.type === 'adjustment' ? 'Adjustment' : 'Transfer';
  const party = transaction.description ? partyLabel(transaction) : null;
  const time = new Date(transaction.createdAt).toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  });
  return [kind, party, time].filter(Boolean).join(' · ');
}

export function TransactionList({
  txLoading,
  transactions,
  txTotal,
  pageSize,
  txPage,
  totalPages,
  loadTx,
}: {
  txLoading: boolean;
  transactions: WalletTransaction[];
  txTotal: number;
  pageSize: number;
  txPage: number;
  totalPages: number;
  loadTx: (page?: number) => Promise<void>;
}) {
  const groups = groupByDay(transactions);
  const rangeStart = txTotal === 0 ? 0 : (txPage - 1) * pageSize + 1;
  const rangeEnd = Math.min(txPage * pageSize, txTotal);

  return (
    <Card className="overflow-hidden">
      <div className="flex items-baseline justify-between gap-3 px-5 pt-5 pb-2">
        <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">Activity</h2>
        {txTotal > 0 ? (
          <p className="text-xs tabular-nums text-neutral-500 dark:text-neutral-400">
            {rangeStart}–{rangeEnd} of {txTotal}
          </p>
        ) : null}
      </div>

      {txLoading && transactions.length === 0 ? (
        <LoadingList label="Loading transactions…" />
      ) : transactions.length === 0 ? (
        <EmptyState
          className="m-3"
          title="No activity yet"
          description="Transfers and adjustments will show up here."
        />
      ) : (
        <div className="pb-2">
          {groups.map((group) => (
            <section key={group.key}>
              <h3 className="px-5 pt-3 pb-1 text-[11px] font-semibold tracking-tight text-neutral-500 dark:text-neutral-400">
                {group.label}
              </h3>
              <ul>
                {group.items.map((transaction) => {
                  const isCredit = transaction.amountCents >= 0;
                  const amount = formatCredits(Math.abs(transaction.amountCents));
                  return (
                    <li
                      key={transaction.id}
                      className="flex items-center gap-3 px-5 py-3 transition-colors hover:bg-neutral-50 dark:hover:bg-white/[0.03]"
                    >
                      <div
                        className={cn(
                          'flex h-9 w-9 shrink-0 items-center justify-center rounded-md',
                          isCredit
                            ? 'bg-emerald-500/10 text-emerald-600 dark:bg-emerald-400/10 dark:text-emerald-400'
                            : 'bg-neutral-100 text-neutral-600 dark:bg-neutral-700/70 dark:text-neutral-300',
                        )}
                      >
                        {isCredit ? (
                          <ArrowDownLeftIcon className="h-4 w-4" aria-hidden />
                        ) : (
                          <ArrowUpRightIcon className="h-4 w-4" aria-hidden />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium text-neutral-900 dark:text-neutral-100">
                          {transactionTitle(transaction, isCredit)}
                        </div>
                        <div className="truncate text-xs text-neutral-500 dark:text-neutral-400">
                          {transactionMeta(transaction)}
                        </div>
                      </div>
                      <div
                        className={cn(
                          'shrink-0 text-sm font-semibold tabular-nums',
                          isCredit
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-neutral-900 dark:text-neutral-100',
                        )}
                      >
                        {isCredit ? '+' : '−'}
                        {amount}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}

      {txTotal > pageSize ? (
        <div className="flex items-center justify-between border-t border-neutral-200 px-5 py-3 dark:border-neutral-700/80">
          <Button variant="ghost" size="sm" onClick={() => loadTx(txPage - 1)} disabled={txPage === 1 || txLoading}>
            Previous
          </Button>
          <span className="text-xs tabular-nums text-neutral-500 dark:text-neutral-400">
            {txPage} / {totalPages}
          </span>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => loadTx(txPage + 1)}
            disabled={txPage * pageSize >= txTotal || txLoading}
          >
            Next
          </Button>
        </div>
      ) : null}
    </Card>
  );
}
