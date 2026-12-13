import { ServerPageCrumb } from '@/pages/server/ServerPageCrumb';
import React, { useCallback, useEffect, useState } from 'react';
import { useLocation, Link } from 'react-router-dom';
import { useAuth } from '@/providers/AuthProvider';
import { useTenants } from '@/providers/TenantProvider';
import { useRoleAccess } from '@/providers/RoleAccessProvider';
import { useApi } from '@/api/client';
import type { TeamPlan, Invoice } from '@/api/domains/billing';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { PageSkeleton } from '@/components/ui/Skeleton';
import { EmptyState } from '@/components/ui/EmptyState';
import { TableShell } from '@/components/ui/TableShell';
import { PlusUpgrade } from '@/components/PlusUpgrade';
import { DocumentTextIcon } from '@heroicons/react/24/outline';

export default function PlanPage() {
  const { token } = useAuth();
  const { selectedTenantId } = useTenants();
  const { can } = useRoleAccess();
  const api = useApi(useCallback(() => token, [token]));
  const { pathname, search } = useLocation();
  const invoicesPage = pathname.endsWith('/invoices');
  const [plan, setPlan] = useState<TeamPlan | null>(null);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [upgrade, setUpgrade] = useState(false);
  useEffect(() => {
    if (!selectedTenantId) return;
    let active = true;
    setLoading(true);
    setError('');
    setPlan(null);
    void Promise.all([
      search.includes('checkout=success') && can('billing:manage')
        ? api.billing.syncPlan(selectedTenantId).then(() => api.billing.plan(selectedTenantId))
        : api.billing.plan(selectedTenantId),
      invoicesPage ? api.billing.invoices(selectedTenantId) : Promise.resolve({ items: [] }),
    ])
      .then(([p, i]) => {
        if (active) {
          setPlan(p);
          setInvoices(i.items);
        }
      })
      .catch((e: Error) => {
        if (active) setError(e.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedTenantId, api, invoicesPage, search, can]);
  async function manage() {
    if (!selectedTenantId) return;
    setBusy(true);
    try {
      window.location.assign((await api.billing.portal(selectedTenantId)).url);
    } catch (cause) {
      setError((cause as Error).message);
      setBusy(false);
    }
  }
  if (loading) return <PageSkeleton title="Billing" layout="cards" />;
  return (
    <div className="space-y-6">
      <ServerPageCrumb group="Billing" section={invoicesPage ? 'Invoices' : 'Plan & subscription'} />
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold">{invoicesPage ? 'Invoices' : 'Plan & subscription'}</h1>
          <p className="mt-1 text-sm text-neutral-500">Manage billing for your selected team.</p>
        </div>
        {can('billing:manage') && (
          <Button variant="secondary" isLoading={busy} onClick={() => void manage()} disabled={!plan?.configured}>
            Manage billing
          </Button>
        )}
      </div>
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
      {invoicesPage ? (
        <TableShell title="Invoices" description="Your team's subscription invoices and receipts.">
          {invoices.length ? (
            <table className="w-full text-left text-sm">
              <thead className="text-neutral-500">
                <tr>
                  {['Invoice', 'Date', 'Total', 'Status', ''].map((t) => (
                    <th className="px-4 py-3 font-medium" key={t}>
                      {t}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {invoices.map((i) => (
                  <tr key={i.id} className="border-t border-neutral-200 dark:border-neutral-800">
                    <td className="px-4 py-3 font-medium">{i.number || i.id}</td>
                    <td className="px-4 py-3">{new Date(i.createdAt).toLocaleDateString()}</td>
                    <td className="px-4 py-3">
                      {new Intl.NumberFormat(undefined, { style: 'currency', currency: i.currency }).format(
                        i.amountCents / 100,
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <Badge>{i.status || 'Pending'}</Badge>
                    </td>
                    <td className="px-4 py-3">
                      {i.url && (
                        <a
                          href={i.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="underline underline-offset-4"
                        >
                          View invoice
                        </a>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <EmptyState
              embedded
              icon={<DocumentTextIcon className="size-5" />}
              title="No invoices yet"
              description="Invoices appear here after your first subscription payment."
            />
          )}
        </TableShell>
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardTitle>Current plan</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-2xl font-semibold">{plan?.plus ? 'Plus' : 'Free'}</h2>
                    {plan?.plus && <Badge>Plus</Badge>}
                  </div>
                  <p className="mt-2 text-sm text-neutral-500">
                    {plan?.plus
                      ? `$7.99 / month · ${plan.cancelAtPeriodEnd ? 'Benefits end' : 'Current period ends'} ${plan.paidUntil ? new Date(plan.paidUntil).toLocaleDateString() : ''}`
                      : 'Everything you need to get started.'}
                  </p>
                  {plan?.status === 'past_due' && (
                    <p className="mt-2 text-sm text-red-600">
                      Payment needs attention. Update your payment method to keep Plus.
                    </p>
                  )}
                </div>
                {!plan?.plus && (
                  <Button disabled={!plan?.configured} onClick={() => setUpgrade(true)}>
                    Explore Plus
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>
          <div className="flex gap-4 text-sm">
            <Link to="/billing/balance/buy" className="underline underline-offset-4">
              Buy credits
            </Link>
            <Link to="/billing/balance/history" className="underline underline-offset-4">
              Purchase history
            </Link>
            <Link to="/account?tab=resources" className="underline underline-offset-4">
              Extra resources
            </Link>
          </div>
        </>
      )}
      <PlusUpgrade open={upgrade} onClose={() => setUpgrade(false)} />
    </div>
  );
}
