import React, { useCallback, useState } from 'react';
import Modal, { ModalFooter } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { useAuth } from '@/providers/AuthProvider';
import { useTenants } from '@/providers/TenantProvider';
import { useApi } from '@/api/client';
import { useRoleAccess } from '@/providers/RoleAccessProvider';

export const plusBenefits = [
  ['More room to build', '+4 GiB RAM, +20 GiB storage, +100% CPU and 2 extra server slots.'],
  ['A better economy', '30% more AFK credits and 20% off resource store prices.'],
  ['Offsite storage included', '20 stored snapshots per team, with free automatic snapshots.'],
  ['More connections', 'Up to 10 extra allocations per server at no credit cost.'],
  ['A little recognition', 'A Plus badge on your profile.'],
  ['Plus-only locations', 'Access to locations with Ryzen hardware as they become available.'],
];
export function PlusUpgrade({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { token } = useAuth();
  const api = useApi(useCallback(() => token, [token]));
  const { selectedTenantId, tenants } = useTenants();
  const { can } = useRoleAccess();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function upgrade() {
    if (!selectedTenantId) return;
    setBusy(true);
    setError('');
    try {
      const result = await api.billing.subscribe(selectedTenantId);
      window.location.assign(result.url);
    } catch (cause) {
      setError((cause as Error).message);
      setBusy(false);
    }
  }
  return (
    <Modal
      zIndex={250}
      open={open}
      onClose={onClose}
      title="Upgrade to Plus"
      className="w-full sm:w-[560px]"
      footer={
        <ModalFooter>
          <Button variant="ghost" data-dialog-cancel="true" onClick={onClose}>
            Maybe later
          </Button>
          <Button onClick={() => void upgrade()} disabled={!can('billing:manage')} isLoading={busy}>
            Upgrade · $7.99 / month
          </Button>
        </ModalFooter>
      }
    >
      <p className="mb-5 text-sm text-neutral-500">
        For your entire {tenants.find((t) => t.id === selectedTenantId)?.name || 'selected'} team. Billed monthly in
        USD. Cancel at the end of any billing period.
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        {plusBenefits.map(([title, detail]) => (
          <div key={title}>
            <h3 className="text-sm font-semibold">{title}</h3>
            <p className="mt-1 text-sm text-neutral-500">{detail}</p>
          </div>
        ))}
      </div>
      {!can('billing:manage') && (
        <p className="mt-4 text-sm text-neutral-500">Ask your team owner or billing manager to upgrade.</p>
      )}
      {error && (
        <p role="alert" className="mt-4 text-sm text-red-600">
          {error}
        </p>
      )}
    </Modal>
  );
}
