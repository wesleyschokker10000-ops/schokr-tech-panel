import { useCallback, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '@/providers/AuthProvider';
import { useApi } from '@/api/client';
import type { WalletEntry } from '@/api/domains/adminOperations';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Select } from '@/components/ui/Select';
import { useAdminData, credits, stamp } from './shared';
import { Directory, OwnerLink, useDirectorySearch } from './Directory';
import { ReasonDialog } from './ReasonDialog';
export function WalletHistory() {
  const { token } = useAuth();
  const api = useApi(useCallback(() => token, [token]));
  const d = useDirectorySearch();
  const [params] = useSearchParams();
  const [source, setSource] = useState('');
  const [selected, setSelected] = useState<WalletEntry | null>(null);
  const q = useAdminData(`wallet-${d.page}-${d.q}-${source}-${params.get('team') || ''}`, () =>
    api.admin.walletHistory(d.page, d.q, source, params.get('team') || ''),
  );
  return (
    <>
      <Directory
        title="Wallet history"
        description="Trace credit movements across every team and record compensating reversals."
        {...d}
        loading={q.loading}
        error={q.error}
        refresh={q.refresh}
        items={q.data?.items}
        total={q.data?.total ?? 0}
        placeholder="Search teams, owners, or transaction IDs"
        filters={
          <div className="w-48">
            <Select
              value={source}
              onChange={(v) => {
                setSource(v);
                d.setPage(1);
              }}
              options={[
                '',
                'admin',
                'purchase',
                'transfer',
                'daily_reward',
                'afk_reward',
                'referral_reward',
                'admin_reversal',
                'transfer_reversal',
                'pocket_transfer',
                'pocket_interest',
                ...(q.data?.sources ?? []),
              ]
                .filter((v, i, a) => a.indexOf(v) === i)
                .map((v) => ({
                  value: v,
                  label: v
                    ? v
                        .replaceAll('_', ' ')
                        .replace(/^./, (c) => c.toUpperCase())
                        .replace(/^Afk /, 'AFK ')
                    : 'All sources',
                }))}
            />
          </div>
        }
        columns={[
          {
            label: 'Team',
            render: (w) => (
              <>
                <p className="font-medium">{w.teamName}</p>
                <OwnerLink id={w.ownerId} name={w.owner} />
              </>
            ),
          },
          {
            label: 'Transaction',
            render: (w) => (
              <>
                <Badge>
                  {w.source
                    .replaceAll('_', ' ')
                    .replace(/^./, (c) => c.toUpperCase())
                    .replace(/^Afk /, 'AFK ')}
                </Badge>
                <details className="mt-2 max-w-xs text-xs text-neutral-500">
                  <summary className="cursor-pointer">Details</summary>
                  <dl className="mt-2 space-y-1 break-all font-mono">
                    <dt>ID</dt>
                    <dd>{w.id}</dd>
                    <dt>Operation</dt>
                    <dd>{w.operationId || '—'}</dd>
                    {w.pocketId && (
                      <>
                        <dt>Pocket</dt>
                        <dd>{w.pocketId}</dd>
                      </>
                    )}
                    {w.reversedBy && (
                      <>
                        <dt>Reversal</dt>
                        <dd>{w.reversedBy}</dd>
                      </>
                    )}
                  </dl>
                </details>
              </>
            ),
          },
          {
            label: 'Credits',
            render: (w) => (
              <span className="whitespace-nowrap font-mono">
                {w.amountCents > 0 ? '+' : ''}
                {credits(w.amountCents)}
              </span>
            ),
          },
          {
            label: 'Description',
            render: (w) => <p className="min-w-40 max-w-xs text-neutral-500">{w.description || '—'}</p>,
          },
          {
            label: 'Time',
            render: (w) => <span className="whitespace-nowrap text-xs text-neutral-500">{stamp(w.createdAt)}</span>,
          },
          {
            label: 'Actions',
            render: (w) =>
              w.reversedBy ? (
                <Badge>Reversed</Badge>
              ) : (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={
                    !!w.pocketId ||
                    w.type === 'pocket_transfer' ||
                    w.source.startsWith('pocket_') ||
                    ['admin_reversal', 'transfer_reversal'].includes(w.source)
                  }
                  onClick={() => setSelected(w)}
                >
                  Reverse credits
                </Button>
              ),
          },
        ]}
        note="Reversals add new ledger entries. They do not refund payments, change resource entitlements, or undo pocket movements. Transfers reverse both wallets together and require enough available credits."
      />
      <ReasonDialog
        open={!!selected}
        title="Reverse credits"
        description={`${selected?.teamName ?? ''} · ${credits(selected?.amountCents ?? 0)} credits. The original entry stays in the ledger.`}
        destructive
        onClose={() => setSelected(null)}
        onSuccess={q.refresh}
        onConfirm={(reason) => api.admin.walletReverse(selected!.id, reason)}
      />
    </>
  );
}
