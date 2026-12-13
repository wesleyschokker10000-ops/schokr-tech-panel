import { useCallback, useEffect, useRef, useState } from 'react';
import { useApi, type WalletTransaction } from '@/api/client';
import { useAuth } from '@/providers/AuthProvider';
import { useSSE } from '@/hooks/useSSE';

export function useWallet(tenantId: string | null) {
  const { token } = useAuth();
  const getTokenFn = useCallback(() => token, [token]);
  const api = useApi(getTokenFn);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [balanceCents, setBalanceCents] = useState(0);
  const [paymentsEnabled, setPaymentsEnabled] = useState(false);
  const [handle, setHandle] = useState<string | null>(null);
  const [txLoading, setTxLoading] = useState(false);
  const [transactions, setTransactions] = useState<WalletTransaction[]>([]);
  const [txPage, setTxPage] = useState(1);
  const [txTotal, setTxTotal] = useState(0);
  const pageSize = 20;

  const tenantIdRef = useRef(tenantId);
  const balanceRequest = useRef(0);
  const transactionRequest = useRef(0);
  useEffect(() => {
    tenantIdRef.current = tenantId;
  }, [tenantId]);

  const refresh = useCallback(async () => {
    const request = ++balanceRequest.current;
    const tid = tenantId;
    if (!tid) return;
    setLoading(true);
    try {
      const w = await api.wallet.get(tid);
      if (tenantIdRef.current !== tid || request !== balanceRequest.current) return;
      setBalanceCents(w.balanceCents || 0);
      setPaymentsEnabled(!!w.paymentsEnabled);
      setHandle(w.handle || null);
    } finally {
      if (tenantIdRef.current === tid && request === balanceRequest.current) setLoading(false);
    }
  }, [tenantId, api]);

  const loadTx = useCallback(
    async (page = 1) => {
      const request = ++transactionRequest.current;
      const tid = tenantId;
      if (!tid) return;
      setTxLoading(true);
      try {
        const r = await api.wallet.transactions(tid, page, pageSize);
        if (tenantIdRef.current !== tid || request !== transactionRequest.current) return;
        setTransactions(r.items || []);
        setTxPage(page);
        setTxTotal(r.meta?.total || 0);
      } finally {
        if (tenantIdRef.current === tid && request === transactionRequest.current) setTxLoading(false);
      }
    },
    [tenantId, api],
  );

  const retry = useCallback(async () => {
    setError(null);
    try {
      await Promise.all([refresh(), loadTx(1)]);
    } catch (failure: unknown) {
      if (tenantIdRef.current === tenantId)
        setError(failure instanceof Error ? failure.message : 'Unable to load your wallet. Please try again.');
    }
  }, [refresh, loadTx, tenantId]);

  const { isConnected } = useSSE({
    tenantIds: token && tenantId ? [tenantId] : [],
    onUpdate: (update) => {
      if (update.type !== 'credits_updated' || update.tenantId !== tenantId) return;
      balanceRequest.current++;
      setBalanceCents(update.data.balanceCents);
      setLoading(false);
      void loadTx(txPage).catch((failure: unknown) => {
        if (tenantIdRef.current === tenantId)
          setError(failure instanceof Error ? failure.message : 'Unable to refresh your wallet.');
      });
    },
  });

  useEffect(() => {
    if (isConnected) void retry();
  }, [isConnected, retry]);

  useEffect(() => {
    setError(null);
    setBalanceCents(0);
    setTransactions([]);
    setPaymentsEnabled(false);
    setHandle(null);
    let active = true;
    void Promise.all([refresh(), loadTx(1)]).catch((failure: unknown) => {
      if (active)
        setError(failure instanceof Error ? failure.message : 'Unable to load your wallet. Please try again.');
    });
    return () => {
      active = false;
    };
  }, [refresh, loadTx]);

  return {
    error,
    loading,
    balanceCents,
    paymentsEnabled,
    handle,
    setBalanceCents,
    setPaymentsEnabled,
    setHandle,
    transactions,
    txLoading,
    txPage,
    txTotal,
    pageSize,
    loadTx,
    refresh,
    retry,
  };
}
