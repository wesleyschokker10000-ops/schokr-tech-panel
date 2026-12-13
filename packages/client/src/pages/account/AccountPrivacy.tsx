import React, { useEffect, useState } from 'react';
import { useApi } from '@/api/client';
import { useAuth } from '@/providers/AuthProvider';
import { useTenants } from '@/providers/TenantProvider';
import { useAlert } from '@/components/ui/Alert';
import { Switch } from '@/components/ui/Switch';

export function AccountPrivacy() {
  const { token, user, refreshUser } = useAuth();
  const { tenants, selectedTenantId } = useTenants();
  const { notify } = useAlert();
  const getToken = React.useCallback(() => token, [token]);
  const api = useApi(getToken);

  const [isPrivate, setIsPrivate] = useState(!!user?.isPrivate);
  const [paymentsEnabled, setPaymentsEnabled] = useState(false);
  const [paymentsLoading, setPaymentsLoading] = useState(false);

  const teamName = tenants.find((t) => t.id === selectedTenantId)?.name;

  useEffect(() => {
    setIsPrivate(!!user?.isPrivate);
  }, [user?.isPrivate]);

  useEffect(() => {
    if (!selectedTenantId) return;
    let cancelled = false;
    api.wallet
      .get(selectedTenantId)
      .then((wallet) => {
        if (!cancelled) setPaymentsEnabled(!!wallet.paymentsEnabled);
      })
      .catch(() => {
        if (!cancelled) setPaymentsEnabled(false);
      });
    return () => {
      cancelled = true;
    };
  }, [api, selectedTenantId]);

  async function togglePrivate(next: boolean) {
    setIsPrivate(next);
    try {
      await api.account.update({ isPrivate: next });
      await refreshUser();
    } catch (err) {
      setIsPrivate(!next);
      notify({ type: 'error', title: 'Could not update privacy', description: (err as Error)?.message || '' });
    }
  }

  async function togglePayments(next: boolean) {
    if (!selectedTenantId) return;
    setPaymentsLoading(true);
    setPaymentsEnabled(next);
    try {
      const res = await api.wallet.updateSettings(selectedTenantId, { paymentsEnabled: next });
      setPaymentsEnabled(!!res.paymentsEnabled);
    } catch (err) {
      setPaymentsEnabled(!next);
      notify({ type: 'error', title: 'Could not update transfers', description: (err as Error)?.message || '' });
    } finally {
      setPaymentsLoading(false);
    }
  }

  return (
    <div className="divide-y divide-neutral-200 overflow-hidden rounded-lg border border-neutral-200 bg-white shadow-sm dark:divide-neutral-800 dark:border-0 dark:bg-neutral-700/50 dark:shadow-none">
      <div className="flex items-center justify-between gap-4 px-4 py-3.5">
        <div>
          <div className="text-sm font-medium text-neutral-900 dark:text-neutral-100">Private account</div>
          <p className="text-xs text-neutral-500">
            Hide your banner, bio, and transfer history. Your profile is public until this is on.
          </p>
        </div>
        <Switch checked={isPrivate} onChange={(next) => void togglePrivate(next)} label="Private account" />
      </div>
      <div className="flex items-center justify-between gap-4 px-4 py-3.5">
        <div>
          <div className="text-sm font-medium text-neutral-900 dark:text-neutral-100">Accept transfers</div>
          <p className="text-xs text-neutral-500">
            {teamName ? `Let people send credits to ${teamName}.` : 'Select a team to change transfer settings.'}
          </p>
        </div>
        <Switch
          checked={paymentsEnabled}
          onChange={(next) => void togglePayments(next)}
          disabled={!selectedTenantId || paymentsLoading}
          label="Accept transfers"
        />
      </div>
    </div>
  );
}

export default AccountPrivacy;
