import { Badge } from '@/components/ui/Badge';
import { LoadingList } from '@/components/ui/Skeleton';
import { useCallback, useEffect, useRef, useState } from 'react';
import { parseCreditAmount } from '@/utils/credits';
import { useApi, type PublicProfile, type WalletTransaction } from '@/api/client';
import { useAuth } from '@/providers/AuthProvider';
import { useTenants } from '@/providers/TenantProvider';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { useAlert } from '@/components/ui/Alert';
import Modal, { ModalFooter } from '@/components/ui/Modal';
import { formatCredits } from '@/utils/format';
import { TransferModal } from '@/pages/wallet/TransferModal';
import { ArrowDownLeftIcon, ArrowUpRightIcon } from '@heroicons/react/24/outline';
export function ProfileModal({ tag, onClose }: { tag: string | null; onClose: () => void }) {
  const { token } = useAuth();
  const { selectedTenantId } = useTenants();
  const { notify } = useAlert();
  const getToken = useCallback(() => token, [token]);
  const api = useApi(getToken);
  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [loading, setLoading] = useState(false);
  const [history, setHistory] = useState<WalletTransaction[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [transferOpen, setTransferOpen] = useState(false);
  const [txTo, setTxTo] = useState('');
  const [txAmount, setTxAmount] = useState('');
  const [txSending, setTxSending] = useState(false);
  const transferBusy = useRef(false);
  const transferIntent = useRef<{
    fingerprint: string;
    key: string;
  } | null>(null);
  useEffect(() => {
    if (!tag) {
      setProfile(null);
      setHistory([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    api.auth
      .profile(tag)
      .then((next) => {
        if (!cancelled) setProfile(next);
      })
      .catch((err) => {
        if (!cancelled) {
          setProfile(null);
          notify({
            type: 'error',
            title: 'Could not open profile',
            description: (err as Error)?.message || '',
          });
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [api, notify, tag]);
  useEffect(() => {
    if (!tag || !selectedTenantId || !profile || profile.isPrivate) {
      setHistory([]);
      return;
    }
    let cancelled = false;
    setHistoryLoading(true);
    api.wallet
      .transactions(selectedTenantId, 1, 12, profile.tag || tag)
      .then((res) => {
        if (!cancelled) setHistory(res.items || []);
      })
      .catch(() => {
        if (!cancelled) setHistory([]);
      })
      .finally(() => {
        if (!cancelled) setHistoryLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [api, profile, selectedTenantId, tag]);
  async function handleTransfer(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedTenantId || transferBusy.current) return;
    const amt = parseCreditAmount(txAmount);
    if (!txTo.trim() || amt === null || amt <= 0) {
      notify({
        type: 'error',
        title: 'Invalid transfer',
        description: 'Enter a recipient and amount.',
      });
      return;
    }
    transferBusy.current = true;
    const fingerprint = JSON.stringify([selectedTenantId, txTo.trim(), amt]);
    if (transferIntent.current?.fingerprint !== fingerprint)
      transferIntent.current = {
        fingerprint,
        key: crypto.randomUUID(),
      };
    setTxSending(true);
    try {
      await api.wallet.transfer(
        selectedTenantId,
        {
          to: txTo.trim(),
          amountCents: amt,
        },
        transferIntent.current.key,
      );
      transferIntent.current = null;
      setTransferOpen(false);
      setTxAmount('');
      notify({
        type: 'success',
        title: 'Transfer sent',
      });
      void api.wallet
        .transactions(selectedTenantId, 1, 12, profile?.tag || tag || undefined)
        .then((res) => setHistory(res.items || []))
        .catch(() =>
          notify({
            type: 'info',
            title: 'Transfer sent',
            description: 'Your history could not refresh. Try refreshing it again.',
          }),
        );
    } catch (err) {
      notify({
        type: 'error',
        title: 'Transfer failed',
        description: (err as Error)?.message || '',
      });
    } finally {
      transferBusy.current = false;
      setTxSending(false);
    }
  }
  const hidden = !!profile?.isPrivate && !profile.isSelf;
  return (
    <>
      <Modal
        open={!!tag}
        onClose={onClose}
        title={profile?.username || 'Profile'}
        subtitle={profile?.discriminator ? `#${profile.discriminator}` : loading ? 'Loading profile' : undefined}
        footer={
          <ModalFooter>
            <Button type="button" variant="ghost" data-dialog-cancel="true" onClick={onClose}>
              Close
            </Button>
          </ModalFooter>
        }
      >
        {loading || !profile ? (
          <LoadingList label="Loading profile…" rows={2} />
        ) : (
          <div>
            {!hidden && profile.bannerUrl && (
              <img src={profile.bannerUrl} alt="" className="mb-4 h-24 w-full rounded-md object-cover" />
            )}
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                <Avatar
                  username={profile.username}
                  imageUrl={hidden ? null : profile.avatarUrl}
                  size={56}
                  className="!rounded-md"
                />
                <div className="min-w-0">
                  {!hidden && profile.isPlus && (
                    <Badge tone="brand" className="mb-2">
                      Plus
                    </Badge>
                  )}
                  {hidden ? (
                    <p className="text-sm text-neutral-500">This account is private.</p>
                  ) : (
                    profile.bio && <p className="text-sm text-neutral-600 dark:text-neutral-300">{profile.bio}</p>
                  )}
                </div>
              </div>
              {!profile.isSelf && profile.paymentsEnabled && (
                <Button
                  type="button"
                  size="sm"
                  className="shrink-0"
                  onClick={() => {
                    setTxTo(profile.tag || profile.username || '');
                    setTxAmount('');
                    setTransferOpen(true);
                  }}
                >
                  Transfer
                </Button>
              )}
            </div>
            {!hidden && (
              <div className="mt-5">
                <div className="text-xs font-medium text-neutral-500">Transactions with you</div>
                {historyLoading ? (
                  <LoadingList label="Loading transfers…" rows={3} />
                ) : history.length === 0 ? (
                  <p className="mt-2 text-xs text-neutral-400">No transfers with this user yet.</p>
                ) : (
                  <ul className="mt-2 divide-y divide-neutral-100 dark:divide-neutral-800">
                    {history.map((tx) => {
                      const incoming = tx.amountCents > 0;
                      return (
                        <li key={tx.id} className="flex items-center gap-2 py-2">
                          {incoming ? (
                            <ArrowDownLeftIcon className="h-4 w-4 text-emerald-600" />
                          ) : (
                            <ArrowUpRightIcon className="h-4 w-4 text-neutral-400" />
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-sm text-neutral-800 dark:text-neutral-200">
                              {tx.description || (incoming ? 'Received' : 'Sent')}
                            </div>
                            <div className="text-[11px] text-neutral-400">
                              {new Date(tx.createdAt).toLocaleString(undefined, {
                                month: 'short',
                                day: 'numeric',
                                hour: 'numeric',
                                minute: '2-digit',
                              })}
                            </div>
                          </div>
                          <div
                            className={`text-sm font-medium tabular-nums ${incoming ? 'text-emerald-600' : 'text-neutral-700 dark:text-neutral-200'}`}
                          >
                            {incoming ? '+' : ''}
                            {formatCredits(tx.amountCents)}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}
          </div>
        )}
      </Modal>
      <TransferModal
        transferOpen={transferOpen}
        setTransferOpen={setTransferOpen}
        handleTransfer={handleTransfer}
        txSending={txSending}
        txTo={txTo}
        setTxTo={setTxTo}
        txAmount={txAmount}
        setTxAmount={setTxAmount}
      />
    </>
  );
}
