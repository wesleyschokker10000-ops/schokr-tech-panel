import { useCallback, useState } from 'react';
import { useAuth } from '@/providers/AuthProvider';
import { useApi } from '@/api/client';
import type { ReferralReview } from '@/api/domains/adminOperations';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Select } from '@/components/ui/Select';
import { useAlert } from '@/components/ui/Alert';
import { credits, stamp, useAdminData } from './shared';
import { Directory, OwnerLink, useDirectorySearch } from './Directory';
import { ReasonDialog } from './ReasonDialog';
export function Referrals() {
  const { token } = useAuth();
  const api = useApi(useCallback(() => token, [token]));
  const d = useDirectorySearch();
  const { notify } = useAlert();
  const [state, setState] = useState('all');
  const [selected, setSelected] = useState<{ row: ReferralReview; decision: 'approved' | 'rejected' } | null>(null);
  const q = useAdminData(`referrals-${d.page}-${d.q}-${state}`, () => api.admin.referrals(d.page, d.q, state));
  return (
    <>
      <Directory
        title="Referral reviews"
        description="Review referral chains, verification signals, and pending rewards."
        {...d}
        loading={q.loading}
        error={q.error}
        refresh={q.refresh}
        items={q.data?.items}
        total={q.data?.total ?? 0}
        placeholder="Search referred users or referrers"
        filters={
          <div className="w-40">
            <Select
              value={state}
              onChange={(v) => {
                setState(v);
                d.setPage(1);
              }}
              options={['all', 'pending', 'approved', 'rejected', 'paid'].map((v) => ({
                value: v,
                label: v === 'all' ? 'All states' : v[0].toUpperCase() + v.slice(1),
              }))}
            />
          </div>
        }
        columns={[
          {
            label: 'Referred user',
            render: (r) => (
              <>
                <OwnerLink id={r.id} name={r.username || r.email} />
                <p className="mt-1 text-xs text-neutral-500">{stamp(r.createdAt)}</p>
              </>
            ),
          },
          {
            label: 'Referrer',
            render: (r) => (
              <>
                <OwnerLink id={r.referrerId} name={r.referrer} />
                <button
                  className="mt-1 block text-xs text-brand hover:underline"
                  onClick={() => d.setSearch(r.referrer)}
                >
                  {r.chainSize} referrals
                </button>
              </>
            ),
          },
          {
            label: 'Verification',
            render: (r) => (
              <div className="min-w-44 space-y-1 text-xs text-neutral-500">
                <p>
                  {r.discordId && r.referrerDiscordId
                    ? 'Both Discord accounts linked'
                    : 'Discord verification incomplete'}
                </p>
                {Number(r.sharedSignupIpAccounts) > 0 && (
                  <p>{r.sharedSignupIpAccounts} other accounts share signup IP</p>
                )}
                {r.state !== 'paid' && Date.now() - new Date(r.createdAt).getTime() > 172800000 && (
                  <p>Claim window expired</p>
                )}
              </div>
            ),
          },
          {
            label: 'Review',
            render: (r) => (
              <>
                <Badge tone={r.state === 'rejected' ? 'danger' : r.state === 'paid' ? 'success' : 'neutral'}>
                  {r.state[0].toUpperCase() + r.state.slice(1)}
                </Badge>
                {r.state === 'paid' && (
                  <p className="mt-1 text-xs text-neutral-500">
                    {credits((r.referrerCreditsCents ?? 0) + (r.referredCreditsCents ?? 0))} credits
                  </p>
                )}
                {r.reviewReason && <p className="mt-1 max-w-xs text-xs text-neutral-500">{r.reviewReason}</p>}
              </>
            ),
          },
          {
            label: 'Actions',
            render: (r) => (
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={r.state === 'paid' || r.state === 'approved'}
                  onClick={() => setSelected({ row: r, decision: 'approved' })}
                >
                  Approve
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={r.state === 'paid' || r.state === 'rejected'}
                  onClick={() => setSelected({ row: r, decision: 'rejected' })}
                >
                  Reject
                </Button>
              </div>
            ),
          },
        ]}
        note="Shared signup IPs are review signals, not proof of abuse. Approval keeps the normal Discord, account-age, and daily-limit checks. Rejection blocks unpaid rewards; paid credits must be reversed in wallet history."
      />
      <ReasonDialog
        open={!!selected}
        title={selected?.decision === 'rejected' ? 'Reject referral' : 'Approve referral'}
        description={selected?.row.username || ''}
        destructive={selected?.decision === 'rejected'}
        onClose={() => setSelected(null)}
        onSuccess={q.refresh}
        onConfirm={async (reason) => {
          const result = await api.admin.referralReview(selected!.row.id, selected!.decision, reason);
          if (selected!.decision === 'approved' && !result.awarded)
            notify({
              type: 'info',
              description: 'Review approved. The reward still requires normal eligibility before it can be paid.',
            });
        }}
      />
    </>
  );
}
