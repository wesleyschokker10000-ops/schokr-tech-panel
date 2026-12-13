import { useCallback, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApi } from '@/api/client';
import { useAuth } from '@/providers/AuthProvider';
import type { AdminPurchase, AdminSubscription } from '@/api/domains/adminOperations';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Select';
import { StatusBadge, Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { Label } from '@/components/ui/Label';
import { SideSheet } from '@/components/ui/SideSheet';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/Tabs';
import { credits, stamp, useAdminData, LoadState } from './shared';
import { Directory, OwnerLink, useDirectorySearch } from './Directory';
import { ReasonDialog } from './ReasonDialog';
const PLAN_STATES = ['all', 'plus', 'free', 'past_due', 'canceled', 'grace'] as const;
type PlanState = (typeof PLAN_STATES)[number];
type PlanAction = 'grant-plus' | 'end-plus' | 'cancel-period' | 'cancel-now' | 'sync';
export function Billing() {
  const [tab, setTab] = useState('purchases');
  return (
    <div className="space-y-6">
      <Tabs value={tab} defaultValue="purchases" onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="purchases">Purchases</TabsTrigger>
          <TabsTrigger value="plans">Plans & subscriptions</TabsTrigger>
        </TabsList>
      </Tabs>
      {tab === 'plans' ? <Plans /> : <Purchases />}
    </div>
  );
}
function Purchases() {
  const { token } = useAuth();
  const api = useApi(useCallback(() => token, [token]));
  const d = useDirectorySearch();
  const [state, setState] = useState('all');
  const [selected, setSelected] = useState<AdminPurchase | null>(null);
  const q = useAdminData(`billing-${d.page}-${d.q}-${state}`, () => api.admin.purchases(d.page, d.q, state));
  return (
    <>
      <Directory
        title="Purchases"
        description="Review credit purchases and safely retry paid orders awaiting fulfilment."
        {...d}
        loading={q.loading}
        error={q.error}
        refresh={q.refresh}
        items={q.data?.items}
        total={q.data?.total ?? 0}
        placeholder="Search teams, owners, or purchase IDs"
        filters={
          <div className="w-40">
            <Select
              value={state}
              onChange={(v) => {
                setState(v);
                d.setPage(1);
              }}
              options={['all', 'pending', 'paid', 'failed'].map((v) => ({
                value: v,
                label: v === 'all' ? 'All states' : v[0].toUpperCase() + v.slice(1),
              }))}
            />
          </div>
        }
        columns={[
          {
            label: 'Team',
            render: (b) => (
              <>
                <p className="font-medium">{b.teamName}</p>
                <OwnerLink id={b.ownerId} name={b.owner} />
              </>
            ),
          },
          {
            label: 'Payment',
            render: (b) => (
              <>
                <p className="whitespace-nowrap font-mono">
                  {(b.amountUsdCents / 100).toLocaleString(undefined, {
                    style: 'currency',
                    currency: b.currency || 'USD',
                  })}
                </p>
                <details className="mt-1 max-w-xs text-xs text-neutral-500">
                  <summary className="cursor-pointer">References</summary>
                  <p className="mt-2 break-all font-mono">{b.id}</p>
                  <p className="break-all font-mono">{b.stripeSessionId || b.stripePaymentIntentId || '—'}</p>
                </details>
              </>
            ),
          },
          { label: 'Credits', render: (b) => <span className="font-mono">{credits(b.creditsCents)}</span> },
          {
            label: 'State',
            render: (b) => <StatusBadge status={b.status} />,
          },
          {
            label: 'Time',
            render: (b) => <span className="whitespace-nowrap text-xs text-neutral-500">{stamp(b.createdAt)}</span>,
          },
          {
            label: 'Actions',
            render: (b) => (
              <Button
                variant="secondary"
                size="sm"
                disabled={b.status === 'paid' || (!b.stripeSessionId && !b.stripePaymentIntentId)}
                onClick={() => setSelected(b)}
              >
                Retry fulfilment
              </Button>
            ),
          },
        ]}
        note="Retrying checks the existing payment with the provider and never creates a charge. Paid purchases cannot be credited twice."
      />
      <ReasonDialog
        open={!!selected}
        title="Retry fulfilment"
        description={selected?.teamName || ''}
        onClose={() => setSelected(null)}
        onSuccess={q.refresh}
        onConfirm={(reason) => api.admin.retryPurchase(selected!.id, reason)}
      />
    </>
  );
}
function Plans() {
  const { token } = useAuth();
  const api = useApi(useCallback(() => token, [token]));
  const d = useDirectorySearch();
  const [state, setState] = useState<PlanState>('all');
  const [selected, setSelected] = useState<AdminSubscription | null>(null);
  const q = useAdminData(`admin-subscriptions-${d.page}-${d.q}-${state}`, () =>
    api.admin.subscriptions(d.page, d.q, state),
  );
  return (
    <>
      <Directory
        title="Plans & subscriptions"
        description="Grant or remove Plus, manage Stripe subscriptions, and review location grace periods."
        {...d}
        loading={q.loading}
        error={q.error}
        refresh={q.refresh}
        items={q.data?.items}
        total={q.data?.total ?? 0}
        placeholder="Search teams or owners"
        filters={
          <div className="w-44">
            <Select
              value={state}
              onChange={(v) => {
                setState(v as PlanState);
                d.setPage(1);
              }}
              options={PLAN_STATES.map((v) => ({
                value: v,
                label:
                  v === 'all'
                    ? 'All plans'
                    : v === 'past_due'
                      ? 'Past due'
                      : v === 'grace'
                        ? 'Location grace'
                        : v[0].toUpperCase() + v.slice(1),
              }))}
            />
          </div>
        }
        columns={[
          {
            label: 'Team',
            render: (t) => (
              <button className="text-left font-medium hover:underline" onClick={() => setSelected(t)}>
                {t.name}
              </button>
            ),
          },
          {
            label: 'Owner',
            render: (t) => (
              <>
                <OwnerLink id={t.ownerUserId} name={t.owner} />
                <p className="text-xs text-neutral-500">{t.email}</p>
              </>
            ),
          },
          {
            label: 'Plan',
            render: (t) => (
              <>
                <Badge>{t.plus ? 'Plus' : 'Free'}</Badge>
                <p className="mt-1 text-xs text-neutral-500">
                  {Number(t.manualOverride) ? 'manual override' : t.status || 'no subscription'}
                </p>
              </>
            ),
          },
          {
            label: 'Renews / ends',
            render: (t) => (
              <span className="whitespace-nowrap text-xs text-neutral-500">
                {t.paidUntil ? stamp(t.paidUntil) : '—'}
                {Number(t.cancelAtPeriodEnd) ? ' · cancels' : ''}
              </span>
            ),
          },
          {
            label: 'Plus locations',
            render: (t) => <span className="font-mono">{t.plusLocationServers}</span>,
          },
          {
            label: 'Grace',
            render: (t) =>
              t.graceUntil ? (
                <span className="whitespace-nowrap text-xs">
                  {new Date(t.graceUntil).getTime() <= Date.now() ? 'Expired' : `Until ${stamp(t.graceUntil)}`}
                </span>
              ) : (
                <span className="text-xs text-neutral-500">—</span>
              ),
          },
          {
            label: 'Actions',
            render: (t) => (
              <Button size="sm" variant="secondary" onClick={() => setSelected(t)}>
                Manage plan
              </Button>
            ),
          },
        ]}
        note="Removing Plus starts a seven-day move-or-delete window for servers in Plus-only locations. After the window they are suspended until moved to a standard location or deleted."
      />
      {selected && <PlanSheet key={selected.id} team={selected} close={() => setSelected(null)} changed={q.refresh} />}
    </>
  );
}
function PlanSheet({ team, close, changed }: { team: AdminSubscription; close: () => void; changed: () => void }) {
  const { token } = useAuth();
  const api = useApi(useCallback(() => token, [token]));
  const q = useAdminData(`admin-subscription-${team.id}`, () => api.admin.subscription(team.id));
  const [days, setDays] = useState('30');
  const [action, setAction] = useState<PlanAction | null>(null);
  const detail = q.data;
  const hasStripe = !!detail?.subscription?.subscriptionId;
  const refresh = () => {
    void q.refresh();
    changed();
  };
  const confirm = async (reason: string) => {
    if (action === 'grant-plus') await api.admin.setTeamPlan(team.id, 'plus', Number(days), reason, hasStripe);
    else if (action === 'end-plus') await api.admin.setTeamPlan(team.id, 'free', undefined, reason, hasStripe);
    else if (action === 'cancel-period') await api.admin.cancelSubscription(team.id, 'period_end', reason);
    else if (action === 'cancel-now') await api.admin.cancelSubscription(team.id, 'now', reason);
    else if (action === 'sync') await api.admin.syncSubscription(team.id, reason);
  };
  const title =
    action === 'grant-plus'
      ? 'Grant Plus'
      : action === 'end-plus'
        ? 'End Plus now'
        : action === 'cancel-period'
          ? 'Cancel at period end'
          : action === 'cancel-now'
            ? 'Cancel subscription now'
            : 'Sync with Stripe';
  const description =
    action === 'grant-plus'
      ? `Grant Plus to ${team.name} for ${days} days.${hasStripe ? ' This cancels the existing Stripe subscription immediately.' : ''}`
      : action === 'end-plus'
        ? `Remove Plus from ${team.name} now.${hasStripe ? ' This cancels the existing Stripe subscription immediately.' : ''} Servers in Plus-only locations get seven days to move or be deleted.`
        : action === 'cancel-period'
          ? `Cancel ${team.name}'s Stripe subscription at the end of the paid period.`
          : action === 'cancel-now'
            ? `Cancel ${team.name}'s Stripe subscription immediately and start the location grace window.`
            : `Refresh ${team.name}'s plan from Stripe.`;
  return (
    <SideSheet open title="Manage plan" onClose={close} closeDisabled={!!action}>
      <div className="space-y-6 p-4 pt-12">
        <div className="pr-10">
          <h2 className="text-lg font-semibold">{team.name}</h2>
          <p className="mt-1 text-sm text-neutral-500">
            {team.owner} · {team.email}
          </p>
        </div>
        <LoadState loading={!detail && q.loading} error={q.error} retry={q.refresh} />
        {detail && (
          <>
            <Card className="space-y-2 p-4 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-neutral-500">Current plan</span>
                <Badge>{detail.plan.plus ? 'Plus' : 'Free'}</Badge>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-neutral-500">Status</span>
                <span>{detail.plan.status}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-neutral-500">Paid until</span>
                <span>{detail.plan.paidUntil ? stamp(detail.plan.paidUntil) : '—'}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-neutral-500">Cancels at period end</span>
                <span>{detail.plan.cancelAtPeriodEnd ? 'Yes' : 'No'}</span>
              </div>
              {Number(detail.subscription?.manualOverride) ? (
                <div className="flex items-center justify-between">
                  <span className="text-neutral-500">Source</span>
                  <span>Staff override</span>
                </div>
              ) : null}
              {detail.stripe && (
                <div className="flex items-center justify-between">
                  <span className="text-neutral-500">Stripe</span>
                  <span>
                    {detail.stripe.status} ·{' '}
                    {detail.stripe.currentPeriodEnd ? stamp(detail.stripe.currentPeriodEnd) : '—'}
                  </span>
                </div>
              )}
              {detail.subscription?.subscriptionId && (
                <p className="break-all pt-1 font-mono text-xs text-neutral-500">
                  {String(detail.subscription.subscriptionId)}
                </p>
              )}
            </Card>
            <Card className="space-y-3 p-4">
              <p className="text-sm font-medium">Grant Plus</p>
              <div>
                <Label htmlFor="plan-days">Duration</Label>
                <Select
                  value={days}
                  onChange={setDays}
                  options={[
                    { value: '30', label: '30 days' },
                    { value: '90', label: '90 days' },
                    { value: '365', label: '365 days' },
                  ]}
                />
              </div>
              <Button variant="secondary" onClick={() => setAction('grant-plus')}>
                Grant Plus
              </Button>
            </Card>
            <Card className="space-y-3 p-4">
              <p className="text-sm font-medium">Change or cancel</p>
              <div className="flex flex-wrap gap-2">
                <Button variant="destructive" onClick={() => setAction('end-plus')}>
                  End Plus now
                </Button>
                {detail.subscription?.subscriptionId && (
                  <>
                    <Button variant="secondary" onClick={() => setAction('cancel-period')}>
                      Cancel at period end
                    </Button>
                    <Button variant="destructive" onClick={() => setAction('cancel-now')}>
                      Cancel immediately
                    </Button>
                    <Button variant="ghost" onClick={() => setAction('sync')}>
                      Sync from Stripe
                    </Button>
                  </>
                )}
              </div>
              {hasStripe && (
                <p className="text-xs text-neutral-500">
                  This team has a Stripe subscription. Manual plan changes cancel it immediately.
                </p>
              )}
            </Card>
            <div className="space-y-2">
              <p className="text-sm font-medium">Plus-only location servers</p>
              {detail.grace.servers.length ? (
                <>
                  {detail.grace.graceUntil && (
                    <p className="text-sm text-neutral-500">
                      {detail.grace.expired
                        ? 'Grace expired. Servers are suspended until moved or deleted.'
                        : `Move or delete by ${stamp(detail.grace.graceUntil)}.`}
                    </p>
                  )}
                  <ul className="space-y-2 text-sm">
                    {detail.grace.servers.map((server) => (
                      <li key={server.id} className="flex items-center justify-between gap-3">
                        <Link className="hover:underline" to={`/server/${server.id}/settings`}>
                          {server.name}
                        </Link>
                        <span className="text-xs text-neutral-500">
                          {server.locationName}
                          {Number(server.plusLocationSuspended) ? ' · suspended' : ''}
                        </span>
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <p className="text-sm text-neutral-500">No servers in Plus-only locations.</p>
              )}
            </div>
            <p className="text-xs text-neutral-500">
              Plan changes are recorded in Activity. A team can be moved between Free and Plus at any time.
            </p>
          </>
        )}
      </div>
      <ReasonDialog
        open={!!action}
        title={title}
        description={description}
        destructive={action === 'end-plus' || action === 'cancel-now'}
        onClose={() => setAction(null)}
        onSuccess={refresh}
        onConfirm={confirm}
      />
    </SideSheet>
  );
}
