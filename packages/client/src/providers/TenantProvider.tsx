import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useApi } from '@/api/client';
import { useAuth } from '@/providers/AuthProvider';

interface TenantSummary {
  id: string;
  name: string;
  packageId?: string;
  role?: string;
}

interface TenantContextValue {
  tenants: TenantSummary[];
  selectedTenantId: string | null;
  setSelectedTenantId: (id: string | null) => void;
  refreshTenants: () => Promise<void>;
}

const TenantContext = createContext<TenantContextValue | undefined>(undefined);

export const TenantProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { token } = useAuth();
  const getTokenFn = useCallback(() => token, [token]);
  const api = useApi(getTokenFn);
  const [tenants, setTenants] = useState<TenantSummary[]>([]);
  // Load selected tenant from storage (if available)
  const getStoredTenantId = useCallback((): string | null => {
    try {
      return localStorage.getItem('ph_selected_tenant_id');
    } catch {
      return null;
    }
  }, []);
  const [selectedTenantIdState, setSelectedTenantIdState] = useState<string | null>(() => {
    try {
      return localStorage.getItem('ph_selected_tenant_id');
    } catch {
      return null;
    }
  });
  // Setter with persistence
  const setSelectedTenantId = useCallback((id: string | null) => {
    setSelectedTenantIdState(id);
    try {
      if (id) localStorage.setItem('ph_selected_tenant_id', id);
      else localStorage.removeItem('ph_selected_tenant_id');
    } catch {}
  }, []);

  const lastRefreshRef = useRef(0);

  const refreshTenants = useCallback(async () => {
    lastRefreshRef.current = Date.now();
    try {
      const r = await api.tenants.list();
      const items = (r.items || []) as TenantSummary[];
      setTenants((prev) => (JSON.stringify(prev) === JSON.stringify(items) ? prev : items));
      // Determine best selected tenant:
      // 1) stored id if still valid
      // 2) current state if still valid
      // 3) first tenant (or null)
      setSelectedTenantIdState((current) => {
        const stored = getStoredTenantId();
        const hasStored = !!(stored && items.some((t) => t.id === stored));
        const hasCurrent = !!(current && items.some((t) => t.id === current));
        const next = hasStored ? stored : hasCurrent ? current : items[0]?.id || null;
        // persist the resolved selection
        try {
          if (next) localStorage.setItem('ph_selected_tenant_id', next);
          else localStorage.removeItem('ph_selected_tenant_id');
        } catch {}
        return next;
      });
    } catch {
      setTenants((prev) => (prev.length === 0 ? prev : []));
    }
  }, [api, getStoredTenantId]);

  useEffect(() => {
    if (!token) {
      setTenants([]);
      setSelectedTenantId(null);
      try {
        localStorage.removeItem('ph_selected_tenant_id');
      } catch {}
      return;
    }
    void refreshTenants();
  }, [token, refreshTenants, setSelectedTenantId]);

  useEffect(() => {
    if (!token) return;
    const onRefocus = () => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastRefreshRef.current < 10_000) return;
      void refreshTenants();
    };
    window.addEventListener('focus', onRefocus);
    document.addEventListener('visibilitychange', onRefocus);
    return () => {
      window.removeEventListener('focus', onRefocus);
      document.removeEventListener('visibilitychange', onRefocus);
    };
  }, [token, refreshTenants]);

  const value = useMemo<TenantContextValue>(
    () => ({
      tenants,
      selectedTenantId: selectedTenantIdState,
      setSelectedTenantId,
      refreshTenants,
    }),
    [tenants, selectedTenantIdState, setSelectedTenantId, refreshTenants],
  );
  return <TenantContext.Provider value={value}>{children}</TenantContext.Provider>;
};

export function useTenants() {
  const ctx = useContext(TenantContext);
  if (!ctx) throw new Error('useTenants must be used within TenantProvider');
  return ctx;
}
