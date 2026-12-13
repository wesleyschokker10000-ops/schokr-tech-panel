import { HiddenPumpkin } from '@/components/halloween/HiddenPumpkin';
import { ValidatedForm, ValidatedInput as Input } from '@/components/ui/ValidatedInput';
import { creditAmountError } from '@/utils/formValidation';
import React, { useEffect, useRef, useState } from 'react';
import { useApi, type UserSearchHit } from '@/api/client';
import { useTenants } from '@/providers/TenantProvider';
import { useAuth } from '@/providers/AuthProvider';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { Label } from '@/components/ui/Label';
import Modal, { ModalFooter } from '@/components/ui/Modal';
export function TransferModal({
  transferOpen,
  setTransferOpen,
  handleTransfer,
  txSending,
  txTo,
  setTxTo,
  txAmount,
  setTxAmount,
  balanceCents,
}: {
  transferOpen: boolean;
  setTransferOpen: React.Dispatch<React.SetStateAction<boolean>>;
  handleTransfer: (e: React.FormEvent) => Promise<void>;
  txSending: boolean;
  txTo: string;
  setTxTo: React.Dispatch<React.SetStateAction<string>>;
  balanceCents?: number | null;
  txAmount: string;
  setTxAmount: React.Dispatch<React.SetStateAction<string>>;
}) {
  const { token } = useAuth();
  const { selectedTenantId } = useTenants();
  const [loadedBalance, setLoadedBalance] = useState<{
    tenantId: string;
    cents: number;
  } | null>(null);
  const [balanceFailed, setBalanceFailed] = useState(false);
  const getToken = React.useCallback(() => token, [token]);
  const api = useApi(getToken);
  const [hits, setHits] = useState<UserSearchHit[]>([]);
  const [openHits, setOpenHits] = useState(false);
  const availableBalance = balanceCents ?? (loadedBalance?.tenantId === selectedTenantId ? loadedBalance.cents : null);
  useEffect(() => {
    if (!transferOpen || !selectedTenantId) return;
    let cancelled = false;
    setLoadedBalance(null);
    setBalanceFailed(false);
    api.wallet
      .get(selectedTenantId)
      .then((wallet) => {
        if (!cancelled)
          setLoadedBalance({
            tenantId: selectedTenantId,
            cents: wallet.balanceCents,
          });
      })
      .catch(() => {
        if (!cancelled) setBalanceFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [api, selectedTenantId, transferOpen]);
  const boxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!transferOpen) {
      setHits([]);
      setOpenHits(false);
      return;
    }
    const q = txTo.trim().replace(/^@/, '');
    if (q.length < 1 || q.includes('#')) {
      setHits([]);
      setOpenHits(false);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      api.auth
        .searchUsers(q)
        .then((res) => {
          if (cancelled) return;
          setHits(res.items || []);
          setOpenHits((res.items || []).length > 0);
        })
        .catch(() => {
          if (!cancelled) setHits([]);
        });
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [api, transferOpen, txTo]);
  return (
    <Modal
      open={transferOpen}
      onClose={() => setTransferOpen(false)}
      title="Transfer credits"
      subtitle="Send to a username, email address, or wallet handle"
      footer={
        <ModalFooter>
          <HiddenPumpkin id="lantern" className="mr-auto" />
          <Button
            type="button"
            variant="ghost"
            size="md"
            onClick={() => setTransferOpen(false)}
            disabled={txSending}
            data-dialog-cancel="true"
          >
            Cancel
          </Button>
          <Button type="submit" size="md" disabled={txSending || availableBalance === null} isLoading={txSending}>
            Send
          </Button>
        </ModalFooter>
      }
      form={<ValidatedForm onSubmit={handleTransfer} />}
    >
      <div className="space-y-3">
        <div ref={boxRef} className="relative">
          <Label htmlFor="transfer-recipient">Recipient</Label>
          <Input
            id="transfer-recipient"
            maxLength={254}
            disabled={txSending}
            value={txTo}
            onChange={(e) => setTxTo(e.target.value)}
            onFocus={() => {
              if (hits.length) setOpenHits(true);
            }}
            placeholder="name#1234, email, or @handle"
            autoComplete="off"
            required
          />
          {openHits && (
            <div className="mt-1 overflow-hidden rounded-md border border-neutral-200 bg-white dark:border-neutral-700 dark:bg-neutral-800">
              {hits.map((hit) => (
                <button
                  key={hit.userId}
                  type="button"
                  className="flex w-full cursor-pointer items-center gap-2 px-2.5 py-2 text-left hover:bg-neutral-100 dark:hover:bg-neutral-700"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    setTxTo(hit.tag || hit.username || '');
                    setOpenHits(false);
                  }}
                >
                  <Avatar username={hit.username} imageUrl={hit.avatarUrl} size={28} className="!rounded-md" />
                  <span className="min-w-0 truncate text-sm font-medium text-neutral-900 dark:text-neutral-100">
                    {hit.username}
                    <span className="ml-1 font-normal text-neutral-400">#{hit.discriminator}</span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
        <div>
          <Label htmlFor="transfer-amount">Amount (credits)</Label>
          <Input
            id="transfer-amount"
            validate={(value) => (availableBalance === null ? undefined : creditAmountError(value, availableBalance))}
            type="text"
            inputMode="decimal"
            pattern="[0-9]+([.,][0-9]{1,2})?"
            disabled={txSending}
            value={txAmount}
            onChange={(e) => setTxAmount(e.target.value)}
            placeholder="0"
            required
          />
        </div>
        {balanceFailed && availableBalance === null && (
          <p role="status" className="text-xs text-red-600 dark:text-red-400">
            Could not load your balance. Close and try again.
          </p>
        )}
      </div>
    </Modal>
  );
}
