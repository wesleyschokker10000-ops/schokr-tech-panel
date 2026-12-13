import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { parseCreditAmount } from '@/utils/credits';
import { useApi } from '@/api/client';
import { useAuth } from '@/providers/AuthProvider';
import { useRoleAccess } from '@/providers/RoleAccessProvider';
import { useTenants } from '@/providers/TenantProvider';
import { Tabs } from '@/components/ui/Tabs';
import { Button } from '@/components/ui/Button';
import { useAlert } from '@/components/ui/Alert';
import { formatCredits } from '@/utils/format';
import { usePathSection } from '@/hooks/usePathSection';
import type { Pocket } from './wallet/types';
import { useWallet } from './wallet/useWallet';
import { OverviewTab } from './wallet/OverviewTab';
import { PocketsTab } from './wallet/PocketsTab';
import { SavingsTab } from './wallet/SavingsTab';
import { StakingTab } from './wallet/StakingTab';
import { TransferModal } from './wallet/TransferModal';
import { CreatePocketModal } from './wallet/CreatePocketModal';
import { TransferPocketModal } from './wallet/TransferPocketModal';
import { ServerPageCrumb } from '@/pages/server/ServerPageCrumb';

export function WalletPage({ embedded = false }: { embedded?: boolean }) {
  const { token } = useAuth();
  const { notify } = useAlert();
  const getTokenFn = useCallback(() => token, [token]);
  const api = useApi(getTokenFn);
  const { selectedTenantId } = useTenants();
  const { can } = useRoleAccess();
  const canManagePockets = can('wallet:manage');
  const pocketBusy = useRef(false);
  const pocketIntent = useRef<{ fingerprint: string; key: string } | null>(null);
  const [transferOpen, setTransferOpen] = useState(false);
  const [txTo, setTxTo] = useState('');
  const [txAmount, setTxAmount] = useState(''); // dollars
  const [txSending, setTxSending] = useState(false);
  const transferBusy = useRef(false);
  const transferIntent = useRef<{ fingerprint: string; key: string } | null>(null);

  const [pockets, setPockets] = useState<Pocket[]>([]);
  const [pocketsLoading, setPocketsLoading] = useState(false);
  const [createPocketOpen, setCreatePocketOpen] = useState(false);
  const [pocketName, setPocketName] = useState('');
  const [pocketColor, setPocketColor] = useState('#3b82f6');
  const [pocketIcon, setPocketIcon] = useState('wallet');
  const [pocketType, setPocketType] = useState<'regular' | 'savings' | 'staking'>('regular');
  const [stakingDuration, setStakingDuration] = useState<number>(7);
  const [pocketCreating, setPocketCreating] = useState(false);
  const [claimingInterest, setClaimingInterest] = useState(false);
  const [transferPocketOpen, setTransferPocketOpen] = useState(false);
  const [selectedPocket, setSelectedPocket] = useState<Pocket | null>(null);
  const [pocketTransferAmount, setPocketTransferAmount] = useState('');
  const [pocketTransferDirection, setPocketTransferDirection] = useState<'to_pocket' | 'from_pocket'>('to_pocket');
  const [pocketTransferring, setPocketTransferring] = useState(false);
  const { section, meta: sectionMeta } = usePathSection(
    {
      overview: { title: 'Overview', description: 'Your balance and recent credit activity.' },
      pockets: { title: 'Pockets', description: 'Organize credits into custom buckets.' },
      savings: { title: 'Savings', description: 'Earn daily interest with flexible withdrawals.' },
      staking: { title: 'Staking', description: 'Lock credits for higher daily rewards.' },
    },
    'overview',
  );

  const regularPockets = useMemo(() => pockets.filter((p) => p.type === 'regular'), [pockets]);
  const savingsPockets = useMemo(() => pockets.filter((p) => p.type === 'savings'), [pockets]);
  const stakingPockets = useMemo(() => pockets.filter((p) => p.type === 'staking'), [pockets]);

  const {
    error,
    retry,
    loading,
    balanceCents,
    paymentsEnabled,
    setBalanceCents,
    transactions,
    txLoading,
    txPage,
    txTotal,
    pageSize,
    loadTx,
  } = useWallet(selectedTenantId);

  const totalPages = useMemo(() => Math.max(1, Math.ceil((txTotal || 0) / pageSize)), [txTotal, pageSize]);

  async function handleTransfer(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedTenantId || transferBusy.current) return;
    const amt = parseCreditAmount(txAmount);
    if (!txTo.trim() || amt === null || amt <= 0) {
      notify({ type: 'error', title: 'Invalid transfer', description: 'Enter a recipient and amount.' });
      return;
    }
    transferBusy.current = true;
    const fingerprint = JSON.stringify([selectedTenantId, txTo.trim(), amt]);
    if (transferIntent.current?.fingerprint !== fingerprint)
      transferIntent.current = { fingerprint, key: crypto.randomUUID() };
    setTxSending(true);
    try {
      const res = await api.wallet.transfer(
        selectedTenantId,
        { to: txTo.trim(), amountCents: amt },
        transferIntent.current.key,
      );
      setBalanceCents(res.balanceCents || 0);
      transferIntent.current = null;
      setTransferOpen(false);
      setTxTo('');
      setTxAmount('');
      notify({ type: 'success', title: 'Transfer sent' });
      void loadTx(1).catch(() =>
        notify({
          type: 'info',
          title: 'Transfer sent',
          description: 'Your history could not refresh. Try refreshing it again.',
        }),
      );
    } catch (err) {
      notify({ type: 'error', title: 'Transfer failed', description: (err as Error)?.message || '' });
    } finally {
      transferBusy.current = false;
      setTxSending(false);
    }
  }

  const loadPockets = useCallback(async () => {
    if (!selectedTenantId) return;
    setPocketsLoading(true);
    try {
      const res = await api.wallet.pockets.list(selectedTenantId);
      setPockets((res.items || []) as Pocket[]);
    } catch (e) {
      notify({ type: 'error', title: 'Failed to load pockets', description: (e as Error)?.message || '' });
    } finally {
      setPocketsLoading(false);
    }
  }, [selectedTenantId, api, notify]);

  async function createPocket(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedTenantId) return;
    setPocketCreating(true);
    try {
      const body: {
        name: string;
        color: string;
        icon: string;
        type: 'regular' | 'savings' | 'staking';
        stakingDurationDays?: number;
      } = {
        name: pocketName,
        color: pocketType === 'regular' ? pocketColor : '#6b7280',
        icon: pocketIcon,
        type: pocketType,
      };
      if (pocketType === 'staking') {
        body.stakingDurationDays = stakingDuration;
      }
      await api.wallet.pockets.create(selectedTenantId, body);
      await loadPockets();
      setCreatePocketOpen(false);
      setPocketName('');
      setPocketColor('#3b82f6');
      setPocketIcon('wallet');
      setPocketType('regular');
      setStakingDuration(7);
      notify({ type: 'success', title: 'Pocket created' });
    } catch (err) {
      notify({ type: 'error', title: 'Failed to create pocket', description: (err as Error)?.message || '' });
    } finally {
      setPocketCreating(false);
    }
  }

  async function claimInterest() {
    if (!selectedTenantId) return;
    setClaimingInterest(true);
    try {
      const res = await api.wallet.pockets.distributeInterest(selectedTenantId);
      await loadPockets();
      if (res.distributed > 0) {
        notify({
          type: 'success',
          title: 'Interest claimed',
          description: `Earned ${formatCredits(res.distributed, { suffix: true })} from ${res.updates.length} pocket(s)`,
        });
      } else {
        notify({ type: 'info', title: 'No interest available', description: 'Interest is distributed once per day' });
      }
    } catch (e) {
      notify({ type: 'error', title: 'Failed to claim interest', description: (e as Error)?.message || '' });
    } finally {
      setClaimingInterest(false);
    }
  }

  async function deletePocket(pocket: Pocket) {
    if (!selectedTenantId) return;
    if (pocket.balanceCents !== 0) {
      notify({ type: 'error', title: 'Cannot delete pocket', description: 'Pocket must be empty before deletion' });
      return;
    }
    try {
      await api.wallet.pockets.delete(selectedTenantId, pocket.id);
      await loadPockets();
      notify({ type: 'success', title: 'Pocket deleted' });
    } catch (e) {
      notify({ type: 'error', title: 'Failed to delete pocket', description: (e as Error)?.message || '' });
    }
  }

  async function transferPocket(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedTenantId || !selectedPocket || pocketBusy.current) return;
    const amt = parseCreditAmount(pocketTransferAmount);
    if (amt === null || amt <= 0) {
      notify({ type: 'error', title: 'Invalid amount', description: 'Enter a valid amount' });
      return;
    }
    const fingerprint = JSON.stringify([selectedTenantId, selectedPocket.id, amt, pocketTransferDirection]);
    if (pocketIntent.current?.fingerprint !== fingerprint)
      pocketIntent.current = { fingerprint, key: crypto.randomUUID() };
    pocketBusy.current = true;
    setPocketTransferring(true);
    try {
      const res = await api.wallet.pockets.transfer(
        selectedTenantId,
        selectedPocket.id,
        {
          amountCents: amt,
          direction: pocketTransferDirection,
        },
        pocketIntent.current.key,
      );
      pocketIntent.current = null;
      if (res.walletBalanceCents !== undefined) {
        setBalanceCents(res.walletBalanceCents);
      }
      await loadPockets();
      setTransferPocketOpen(false);
      setPocketTransferAmount('');
      notify({ type: 'success', title: 'Transfer completed' });
    } catch (caught) {
      const err = caught as { message?: string; error?: string } | undefined;
      const errorMessage = err?.message || err?.error || 'An error occurred';
      notify({ type: 'error', title: 'Transfer failed', description: errorMessage });
    } finally {
      pocketBusy.current = false;
      setPocketTransferring(false);
    }
  }

  useEffect(() => {
    if (selectedTenantId) {
      void loadPockets();
    }
  }, [selectedTenantId, loadPockets]);

  const pocketLimitReached = pockets.length >= 10;
  const headerActions =
    section === 'pockets' ? (
      <Button
        onClick={() => {
          setPocketType('regular');
          setCreatePocketOpen(true);
        }}
        disabled={!selectedTenantId || pocketLimitReached}
        size="md"
      >
        Create pocket
      </Button>
    ) : section === 'savings' ? (
      <>
        {savingsPockets.some((p) => p.balanceCents > 0) && (
          <Button
            onClick={claimInterest}
            disabled={!selectedTenantId || claimingInterest}
            isLoading={claimingInterest}
            size="md"
            variant="secondary"
          >
            Claim interest
          </Button>
        )}
        <Button
          onClick={() => {
            setPocketType('savings');
            setCreatePocketOpen(true);
          }}
          disabled={!selectedTenantId || pocketLimitReached}
          size="md"
        >
          Create savings
        </Button>
      </>
    ) : section === 'staking' ? (
      <>
        {stakingPockets.some((p) => p.balanceCents > 0) && (
          <Button
            onClick={claimInterest}
            disabled={!selectedTenantId || claimingInterest}
            isLoading={claimingInterest}
            size="md"
            variant="secondary"
          >
            Claim interest
          </Button>
        )}
        <Button
          onClick={() => {
            setPocketType('staking');
            setCreatePocketOpen(true);
          }}
          disabled={!selectedTenantId || pocketLimitReached}
          size="md"
        >
          Create staking
        </Button>
      </>
    ) : null;

  return (
    <div className="space-y-6">
      {!embedded ? (
        <>
          <ServerPageCrumb group="Wallet" section={sectionMeta.title} />
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between pb-2">
            <div>
              <h1 className="text-xl font-semibold text-neutral-900 dark:text-neutral-100">{sectionMeta.title}</h1>
              <p className="text-sm text-neutral-600 dark:text-neutral-400">{sectionMeta.description}</p>
            </div>
            {headerActions ? (
              <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
                {canManagePockets ? headerActions : null}
              </div>
            ) : null}
          </div>
        </>
      ) : null}
      {error && (
        <div
          role="alert"
          className="rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-900 dark:border-red-900 dark:bg-red-950/30 dark:text-red-200"
        >
          <p>{error}</p>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void retry()}
            disabled={loading || txLoading}
            className="mt-2"
          >
            Retry loading wallet
          </Button>
        </div>
      )}
      <Tabs defaultValue="overview" value={section} className="w-full">
        <OverviewTab
          loading={loading}
          canTransfer={can('wallet:transfer')}
          balanceCents={balanceCents}
          paymentsEnabled={paymentsEnabled}
          selectedTenantId={selectedTenantId}
          setTransferOpen={setTransferOpen}
          txLoading={txLoading}
          transactions={transactions}
          txTotal={txTotal}
          pageSize={pageSize}
          txPage={txPage}
          totalPages={totalPages}
          loadTx={loadTx}
        />

        <fieldset disabled={!canManagePockets} className="min-w-0">
          <PocketsTab
            pocketsLoading={pocketsLoading}
            regularPockets={regularPockets}
            setPocketType={setPocketType}
            setCreatePocketOpen={setCreatePocketOpen}
            setSelectedPocket={setSelectedPocket}
            setPocketTransferDirection={setPocketTransferDirection}
            setTransferPocketOpen={setTransferPocketOpen}
            deletePocket={deletePocket}
          />

          <SavingsTab
            pocketsLoading={pocketsLoading}
            savingsPockets={savingsPockets}
            setSelectedPocket={setSelectedPocket}
            setPocketType={setPocketType}
            setCreatePocketOpen={setCreatePocketOpen}
            setPocketTransferDirection={setPocketTransferDirection}
            setTransferPocketOpen={setTransferPocketOpen}
            deletePocket={deletePocket}
          />

          <StakingTab
            pocketsLoading={pocketsLoading}
            stakingPockets={stakingPockets}
            setPocketType={setPocketType}
            setCreatePocketOpen={setCreatePocketOpen}
            setSelectedPocket={setSelectedPocket}
            setPocketTransferDirection={setPocketTransferDirection}
            setTransferPocketOpen={setTransferPocketOpen}
            deletePocket={deletePocket}
          />
        </fieldset>
      </Tabs>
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

      <CreatePocketModal
        createPocketOpen={createPocketOpen}
        setCreatePocketOpen={setCreatePocketOpen}
        pocketType={pocketType}
        createPocket={createPocket}
        pocketCreating={pocketCreating}
        pocketName={pocketName}
        setPocketName={setPocketName}
        stakingDuration={stakingDuration}
        setStakingDuration={setStakingDuration}
        pocketColor={pocketColor}
        setPocketColor={setPocketColor}
      />

      <TransferPocketModal
        transferPocketOpen={transferPocketOpen}
        setTransferPocketOpen={setTransferPocketOpen}
        pocketTransferDirection={pocketTransferDirection}
        selectedPocket={selectedPocket}
        transferPocket={transferPocket}
        balanceCents={balanceCents}
        pocketTransferring={pocketTransferring}
        pocketTransferAmount={pocketTransferAmount}
        setPocketTransferAmount={setPocketTransferAmount}
      />
    </div>
  );
}
