import { LoadingList } from '@/components/ui/Skeleton';
import { StatusBadge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/EmptyState';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { ValidatedInput as Input, ValidatedForm } from '@/components/ui/ValidatedInput';
import { parseCreditAmount } from '@/utils/credits';
import { purchaseAmountError } from '@/utils/formValidation';
import { Label } from '@/components/ui/Label';
import Modal, { ModalFooter } from '@/components/ui/Modal';
import { Spinner } from '@/components/ui/Spinner';
import { Tooltip } from '@/components/ui/Tooltip';
import { useApi, type Purchase } from '@/api/client';
import { useAuth } from '@/providers/AuthProvider';
import { useTenants } from '@/providers/TenantProvider';
import { useAlert } from '@/components/ui/Alert';
import { XMarkIcon } from '@heroicons/react/24/outline';
import { usePathSection } from '@/hooks/usePathSection';
import { formatWholeCredits } from '@/utils/format';
import { ServerPageCrumb } from '@/pages/server/ServerPageCrumb';
import { CREDIT_SALE, isCreditSaleActive } from '@heliactyl/types/halloween';
import { CreditSaleBanner } from '@/components/halloween/CreditSaleBanner';
const CREDITS_PER_USD = 750;
const MIN_USD_CENTS = 500; // $5.00 minimum
const MAX_USD_CENTS = 200000; // $2,000.00 maximum

function formatUsdCents(cents: number) {
  const abs = Math.abs(cents);
  const s = (abs / 100).toFixed(2);
  return (cents < 0 ? '-' : '') + '$' + s;
}
export function BillingPage() {
  const { token } = useAuth();
  const getTokenFn = useCallback(() => token, [token]);
  const api = useApi(getTokenFn);
  const { selectedTenantId } = useTenants();
  const { notify } = useAlert();
  const [buyOpen, setBuyOpen] = useState(false);
  const [amountStr, setAmountStr] = useState('');
  const [creating, setCreating] = useState(false);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [loadingPurchases, setLoadingPurchases] = useState(false);
  const [purchaseToCancel, setPurchaseToCancel] = useState<{
    id: string;
    amountUsdCents: number;
  } | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const { section, meta: sectionMeta } = usePathSection(
    {
      buy: {
        title: 'Buy credits',
        description: 'Top up your team balance securely through Stripe Checkout.',
      },
      history: {
        title: 'Purchase history',
        description: 'Review completed, pending, and failed purchases.',
      },
    },
    'buy',
  );
  const hasPaidPurchase = useMemo(() => purchases.some((p) => p.status === 'paid'), [purchases]);
  const hasPendingPurchase = useMemo(() => purchases.some((p) => p.status === 'pending'), [purchases]);
  const isFirstPurchase = useMemo(() => !hasPaidPurchase, [hasPaidPurchase]);
  const amountUsdCents = parseCreditAmount(amountStr) ?? 0;
  const creditSaleActive = isCreditSaleActive();
  const creditsCents = useMemo(() => {
    if (!amountUsdCents) return 0;
    const credits = (amountUsdCents / 100) * CREDITS_PER_USD;
    const sale = creditSaleActive ? 1 + CREDIT_SALE.bonusPercent / 100 : 1;
    return Math.round(credits * 100 * sale);
  }, [amountUsdCents, creditSaleActive]);
  const bonusCreditsCents = useMemo(
    () => (isFirstPurchase ? Math.round(creditsCents * 0.15) : 0),
    [isFirstPurchase, creditsCents],
  );
  const totalWithBonusCents = useMemo(() => creditsCents + bonusCreditsCents, [creditsCents, bonusCreditsCents]);
  async function startCheckout(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedTenantId) return;
    if (purchaseAmountError(amountStr)) {
      notify({
        type: 'error',
        title: 'Enter an amount',
        description: 'Minimum purchase is $5.00.',
      });
      return;
    }
    setCreating(true);
    try {
      const res = await api.billing.checkout(selectedTenantId, amountUsdCents);
      if (res?.url) {
        window.location.href = res.url;
      } else {
        notify({
          type: 'error',
          title: 'Checkout failed',
          description: 'No checkout URL returned.',
        });
      }
    } catch (err) {
      notify({
        type: 'error',
        title: 'Checkout failed',
        description: (err as Error)?.message || '',
      });
    } finally {
      setCreating(false);
    }
  }
  const loadPurchases = useCallback(async () => {
    if (!selectedTenantId) return;
    setLoadingPurchases(true);
    try {
      const r = await api.billing.purchases(selectedTenantId);
      setPurchases(r.items || []);
    } finally {
      setLoadingPurchases(false);
    }
  }, [api, selectedTenantId]);
  useEffect(() => {
    void loadPurchases();
  }, [loadPurchases]);
  useEffect(() => {
    const url = new URL(window.location.href);
    const sessionId = url.searchParams.get('session_id');
    const cancelled = url.searchParams.get('cancelled');
    if (!selectedTenantId) return;
    if (cancelled) {
      notify({
        type: 'info',
        title: 'Checkout cancelled',
      });
      url.searchParams.delete('cancelled');
      window.history.replaceState({}, '', url.toString());
      return;
    }
    if (sessionId) {
      void (async () => {
        try {
          const res = await api.billing.confirm(selectedTenantId, sessionId);
          if (res?.ok) {
            notify({
              type: 'success',
              title: 'Payment confirmed',
            });
            await loadPurchases();
          } else {
            notify({
              type: 'error',
              title: 'Confirmation failed',
            });
          }
        } catch (e) {
          notify({
            type: 'error',
            title: 'Confirmation failed',
            description: (e as Error)?.message || '',
          });
        } finally {
          url.searchParams.delete('session_id');
          window.history.replaceState({}, '', url.toString());
        }
      })();
    }
  }, [api, selectedTenantId, loadPurchases, notify]);
  if (!selectedTenantId) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Select a team</CardTitle>
        </CardHeader>
      </Card>
    );
  }
  return (
    <div className="space-y-6">
      <ServerPageCrumb group="Billing" section={sectionMeta.title} />
      <div className="pb-2">
        <h1 className="text-xl font-semibold text-neutral-900 dark:text-neutral-100">{sectionMeta.title}</h1>
        <p className="text-sm text-neutral-600 dark:text-neutral-400">{sectionMeta.description}</p>
      </div>

      {hasPendingPurchase && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-900/20 dark:text-amber-200">
          A payment is pending. After payment, confirmation can take up to 5 minutes.
        </div>
      )}

      {section === 'buy' && (
        <>
          {isFirstPurchase && (
            <div className="rounded-lg border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900 dark:border-blue-900/60 dark:bg-blue-900/20 dark:text-blue-200">
              <span className="font-semibold">First purchase bonus:</span> get 15% extra credits on your first
              successful payment.
            </div>
          )}

          {creditSaleActive && <CreditSaleBanner />}

          <Card>
            <CardHeader>
              <CardTitle className="text-lg font-semibold">Stripe checkout</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="text-sm text-neutral-600 dark:text-neutral-300">
                Payments are processed only through Stripe Checkout to reduce fraud and card disputes. Minimum top-up is{' '}
                {formatUsdCents(MIN_USD_CENTS)}.
              </p>
              <div className="flex flex-wrap gap-2">
                {[500, 1000, 2500, 5000].map((v) => (
                  <Button
                    key={v}
                    type="button"
                    size="md"
                    variant="secondary"
                    onClick={() => {
                      setAmountStr((v / 100).toFixed(2));
                      setBuyOpen(true);
                    }}
                  >
                    {formatUsdCents(v)}
                  </Button>
                ))}
              </div>
              <div className="flex items-center justify-between rounded-lg border border-neutral-200 bg-neutral-50 p-3 dark:border-neutral-800 dark:bg-neutral-900/40">
                <div>
                  <div className="text-xs text-neutral-500">Rate</div>
                  <div className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                    {creditSaleActive ? (
                      <>
                        <span className="line-through text-neutral-400">{CREDITS_PER_USD} credits = $1.00</span>{' '}
                        <span className="text-brand">
                          {Math.round(CREDITS_PER_USD * (1 + CREDIT_SALE.bonusPercent / 100))} credits = $1.00
                        </span>
                      </>
                    ) : (
                      `${CREDITS_PER_USD} credits = $1.00`
                    )}
                  </div>
                </div>
                <Button size="md" onClick={() => setBuyOpen(true)}>
                  Open checkout
                </Button>
              </div>
            </CardContent>
          </Card>
        </>
      )}

      {section === 'history' && (
        <Card>
          <CardHeader>
            <CardTitle className="text-lg font-semibold">Purchases</CardTitle>
          </CardHeader>
          <CardContent>
            {loadingPurchases && purchases.length === 0 ? (
              <LoadingList label="Loading purchases…" />
            ) : purchases.length === 0 ? (
              <EmptyState title="No purchases yet" description="Your purchases will show up here." />
            ) : (
              <div className="space-y-3">
                {purchases.map((p) => {
                  const isPending = p.status === 'pending';
                  const isPaid = p.status === 'paid';
                  return (
                    <div
                      key={p.id}
                      className="relative rounded-lg border border-neutral-200 bg-white p-4 transition-colors hover:border-neutral-300 dark:border-transparent dark:bg-neutral-800 dark:hover:border-neutral-600"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <StatusBadge status={isPaid ? 'paid' : isPending ? 'pending' : 'failed'} />
                            <div className="flex items-center gap-1 text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                              <span className="truncate">
                                {isPaid ? 'Credits purchase' : isPending ? 'Awaiting payment' : 'Purchase cancelled'}
                              </span>
                              {isPending && (
                                <Tooltip content="Cancel pending purchase">
                                  <Button
                                    variant="ghost"
                                    size="md"
                                    className="h-7 w-7 shrink-0 p-1 text-red-600"
                                    onClick={() =>
                                      setPurchaseToCancel({
                                        id: p.id,
                                        amountUsdCents: p.amountUsdCents,
                                      })
                                    }
                                    aria-label="Cancel pending purchase"
                                  >
                                    <XMarkIcon className="h-4 w-4" />
                                  </Button>
                                </Tooltip>
                              )}
                            </div>
                          </div>
                          <div className="mt-1 truncate text-xs text-neutral-500 dark:text-neutral-400">
                            {new Date(p.createdAt).toLocaleString()}{' '}
                            {p.completedAt ? `· completed ${new Date(p.completedAt).toLocaleString()}` : ''}
                          </div>
                        </div>
                        <div className="shrink-0 text-right">
                          <div className="text-sm font-semibold">{formatUsdCents(p.amountUsdCents)}</div>
                          <div className="text-xs text-neutral-500">+ {formatWholeCredits(p.creditsCents)}</div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <Modal
        open={buyOpen}
        onClose={() => setBuyOpen(false)}
        title="Buy credits"
        subtitle="Complete payment in Stripe Checkout"
        footer={
          <ModalFooter>
            <Button type="button" variant="ghost" size="md" onClick={() => setBuyOpen(false)} data-dialog-cancel="true">
              Cancel
            </Button>
            <Button type="submit" size="md" isLoading={creating} disabled={!!purchaseAmountError(amountStr)}>
              Continue to Stripe
            </Button>
          </ModalFooter>
        }
        form={<ValidatedForm onSubmit={startCheckout} />}
      >
        <div className="space-y-4">
          <div>
            <Label htmlFor="checkout-amount" className="text-sm">
              You'll pay
            </Label>
            <div className="relative">
              <span className="pointer-events-none absolute top-0 h-[34px] left-3 flex items-center text-neutral-500">
                $
              </span>
              <Input
                className="pl-6"
                value={amountStr}
                onChange={(e) => setAmountStr(e.target.value)}
                id="checkout-amount"
                required
                validate={purchaseAmountError}
                placeholder="0.00"
                inputMode="decimal"
              />
            </div>
            <p className="mt-1 text-xs text-neutral-500">
              Minimum {formatUsdCents(MIN_USD_CENTS)}, maximum {formatUsdCents(MAX_USD_CENTS)}.
            </p>
          </div>

          <div className="rounded-lg border border-neutral-200 bg-neutral-50 p-3 text-sm dark:border-neutral-800 dark:bg-neutral-900/40">
            <div className="flex items-center justify-between">
              <span className="text-neutral-600 dark:text-neutral-300">You'll receive</span>
              <span className="font-semibold text-neutral-900 dark:text-neutral-100">
                {isFirstPurchase ? formatWholeCredits(totalWithBonusCents) : formatWholeCredits(creditsCents)}
              </span>
            </div>
            {isFirstPurchase && (
              <div className="mt-1 text-xs text-neutral-600 dark:text-neutral-300">
                Includes 15% first-purchase bonus.
              </div>
            )}
          </div>
        </div>
      </Modal>

      {purchaseToCancel && (
        <Modal
          open={!!purchaseToCancel}
          onClose={() => setPurchaseToCancel(null)}
          title="Cancel pending purchase"
          subtitle="Payment is not completed yet"
          footer={
            <ModalFooter>
              <Button type="button" variant="ghost" size="md" onClick={() => setPurchaseToCancel(null)}>
                Keep pending
              </Button>
              <Button
                type="button"
                variant="destructive"
                size="md"
                isLoading={cancelling}
                onClick={async () => {
                  setCancelling(true);
                  try {
                    await api.billing.cancelPurchase(selectedTenantId, purchaseToCancel.id);
                    setPurchaseToCancel(null);
                    await loadPurchases();
                    notify({
                      type: 'success',
                      title: 'Purchase cancelled',
                    });
                  } catch (e) {
                    notify({
                      type: 'error',
                      title: 'Cancel failed',
                      description: (e as Error)?.message || '',
                    });
                  } finally {
                    setCancelling(false);
                  }
                }}
              >
                Cancel purchase
              </Button>
            </ModalFooter>
          }
        >
          <div className="space-y-4">
            <div className="text-sm text-neutral-600 dark:text-neutral-300">
              This will cancel the pending purchase of {formatUsdCents(purchaseToCancel.amountUsdCents)}.
            </div>
          </div>
        </Modal>
      )}

      {loadingPurchases && purchases.length > 0 && (
        <div className="fixed bottom-6 right-6 rounded-full border border-neutral-200 bg-white p-2 shadow-sm dark:border-neutral-700 dark:bg-neutral-900">
          <Spinner className="h-4 w-4" />
        </div>
      )}
    </div>
  );
}
