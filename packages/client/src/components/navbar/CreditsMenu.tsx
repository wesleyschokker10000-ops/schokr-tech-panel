import { DropdownScrollArea } from '@/components/ui/DropdownScrollArea';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApi, type WalletTransaction } from '@/api/client';
import { useAuth } from '@/providers/AuthProvider';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { useAlert } from '@/components/ui/Alert';
import { formatCredits } from '@/components/navbar/format';
import { TransferModal } from '@/pages/wallet/TransferModal';

const tones = [
  { bg: 'bg-orange-500', text: 'text-orange-950' },
  { bg: 'bg-amber-400', text: 'text-amber-950' },
  { bg: 'bg-sky-500', text: 'text-white' },
  { bg: 'bg-emerald-500', text: 'text-emerald-950' },
  { bg: 'bg-violet-500', text: 'text-white' },
  { bg: 'bg-rose-400', text: 'text-rose-950' },
];

function toneFor(handle: string) {
  let hash = 0;
  for (const ch of handle) hash = (hash + ch.charCodeAt(0)) % tones.length;
  return tones[hash] ?? tones[0];
}

function recentContacts(items: WalletTransaction[]) {
  const seen = new Set<string>();
  const handles: string[] = [];
  const sorted = [...items].toSorted((a, b) => b.createdAt.localeCompare(a.createdAt));
  for (const tx of sorted) {
    if (tx.type !== 'transfer' || !tx.counterpartyHandle) continue;
    const handle = tx.counterpartyHandle.replace(/^@/, '').toLowerCase();
    if (!handle || seen.has(handle)) continue;
    seen.add(handle);
    handles.push(handle);
    if (handles.length >= 6) break;
  }
  return handles;
}

export function CreditsMenu({
  open,
  tenantId,
  balanceCents,
  onClose,
  onBalance,
}: {
  open: boolean;
  tenantId: string | null;
  balanceCents: number | null;
  onClose: () => void;
  onBalance: (cents: number) => void;
}) {
  const navigate = useNavigate();
  const { token } = useAuth();
  const { notify } = useAlert();
  const getToken = useCallback(() => token, [token]);
  const api = useApi(getToken);
  const [contacts, setContacts] = useState<string[]>([]);
  const [contactsLoading, setContactsLoading] = useState(false);
  const [transferOpen, setTransferOpen] = useState(false);
  const [txTo, setTxTo] = useState('');
  const [txAmount, setTxAmount] = useState('');
  const [txSending, setTxSending] = useState(false);

  useEffect(() => {
    if (!open || !tenantId) return;
    let cancelled = false;
    setContactsLoading(true);
    api.wallet
      .transactions(tenantId, 1, 30)
      .then((res) => {
        if (!cancelled) setContacts(recentContacts(res.items || []));
      })
      .catch(() => {
        if (!cancelled) setContacts([]);
      })
      .finally(() => {
        if (!cancelled) setContactsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [api, open, tenantId]);

  function startTransfer(handle?: string) {
    setTxTo(handle ? `@${handle}` : '');
    setTxAmount('');
    setTransferOpen(true);
    onClose();
  }

  async function handleTransfer(e: FormEvent) {
    e.preventDefault();
    if (!tenantId) return;
    const amt = Math.round(Math.max(0, Number.parseFloat(txAmount || '0')) * 100);
    if (!txTo || amt <= 0) {
      notify({ type: 'error', title: 'Invalid transfer', description: 'Enter a recipient and amount.' });
      return;
    }
    setTxSending(true);
    try {
      const res = await api.wallet.transfer(tenantId, { to: txTo.trim(), amountCents: amt });
      onBalance(res.balanceCents || 0);
      setTransferOpen(false);
      setTxTo('');
      setTxAmount('');
      notify({ type: 'success', title: 'Transfer sent' });
    } catch (err) {
      notify({ type: 'error', title: 'Transfer failed', description: (err as Error)?.message || '' });
    } finally {
      setTxSending(false);
    }
  }

  return (
    <>
      <div>
        <DropdownScrollArea maxHeight="min(22rem, calc(100dvh - 7rem))">
          <div className="px-3.5 pt-3.5 pb-3">
            <div className="text-xs font-medium text-neutral-500 dark:text-neutral-400">Credits</div>
            <div
              data-morph-target
              className="invisible mt-1 text-2xl font-semibold tracking-tight text-neutral-900 tabular-nums dark:text-neutral-100"
            >
              {balanceCents == null ? '—' : formatCredits(balanceCents)}
            </div>
            <Button type="button" size="md" className="mt-3 w-full" onClick={() => startTransfer()}>
              Transfer
            </Button>
          </div>
          <div className="border-t border-neutral-100 px-3.5 pt-3 pb-3.5 dark:border-neutral-700">
            <div className="text-xs font-medium text-neutral-500 dark:text-neutral-400">Quick transfer</div>
            {contactsLoading ? (
              <div className="mt-2.5 flex items-center">
                {Array.from({ length: 4 }, (_, index) => (
                  <span
                    key={index}
                    className="-ml-2.5 h-8 w-8 rounded-full bg-neutral-200 ring-2 ring-white first:ml-0 dark:bg-neutral-700 dark:ring-neutral-800"
                  />
                ))}
              </div>
            ) : contacts.length === 0 ? (
              <p className="mt-2 text-xs text-neutral-400 dark:text-neutral-500">
                People you send credits to will show up here.
              </p>
            ) : (
              <div className="group/stack mt-2.5 flex items-center">
                {contacts.map((handle, index) => {
                  const tone = toneFor(handle);
                  return (
                    <button
                      key={handle}
                      type="button"
                      title={`@${handle}`}
                      aria-label={`Transfer to @${handle}`}
                      onClick={() => startTransfer(handle)}
                      className="relative -ml-2.5 cursor-pointer rounded-full ring-2 ring-white transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] first:ml-0 hover:!z-20 hover:scale-110 group-hover/stack:ml-1 group-hover/stack:first:ml-0 dark:ring-neutral-800"
                      style={{ zIndex: contacts.length - index, transitionDelay: `${index * 30}ms` }}
                    >
                      <Avatar
                        username={handle}
                        size={32}
                        className="rounded-full"
                        fallbackClassName={tone.bg}
                        fallbackTextClassName={`${tone.text} font-semibold`}
                      />
                    </button>
                  );
                })}
              </div>
            )}
            <button
              type="button"
              onClick={() => {
                onClose();
                void navigate('/billing/credits/overview');
              }}
              className="mt-3 cursor-pointer text-xs font-medium text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-200"
            >
              Open wallet
            </button>
          </div>
        </DropdownScrollArea>
      </div>
      <TransferModal
        transferOpen={transferOpen}
        setTransferOpen={setTransferOpen}
        handleTransfer={handleTransfer}
        txSending={txSending}
        txTo={txTo}
        setTxTo={setTxTo}
        balanceCents={balanceCents}
        txAmount={txAmount}
        setTxAmount={setTxAmount}
      />
    </>
  );
}
