import { useSSE } from '@/hooks/useSSE';
import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef, ReactNode } from 'react';
import { useAuth } from './AuthProvider';
import { useTenants } from './TenantProvider';
import { useApi } from '../api/client';
import type {
  AuditEntry,
  EggInfo,
  LocationInfo,
  PageMeta,
  ServerDetails,
  ServerSummary,
  TenantMember,
  TenantResources,
} from '../api/client';
import { LoadingScreen } from '../components/LoadingScreen';

/** GET api/tenants/:tenantId/wallet response (api.wallet.get). */
interface WalletInfo {
  balanceCents: number;
  paymentsEnabled: boolean;
  handle: string | null;
}

interface DataCache {
  // Global data
  locations: LocationInfo[];
  eggs: EggInfo[];

  // Tenant-specific data (keyed by tenantId)
  resources: Record<string, TenantResources>;
  members: Record<string, TenantMember[]>;
  servers: Record<string, ServerSummary[]>;
  serverDetails: Record<string, Record<string, ServerDetails>>; // tenantId -> serverId -> details
  wallet: Record<string, WalletInfo>;
  auditLogs: Record<string, { items: AuditEntry[]; meta?: PageMeta }>;
}

interface DataCacheContextValue {
  cache: DataCache;
  isLoading: boolean;
  isReady: boolean;
  refreshCache: (tenantId?: string) => Promise<void>;
  refreshResources: (tenantId: string) => Promise<TenantResources>;
  refreshServers: (tenantId: string) => Promise<void>;
  refreshServerDetails: (tenantId: string, serverId: string) => Promise<void>;
}

const DataCacheContext = createContext<DataCacheContextValue | undefined>(undefined);

export const useDataCache = () => {
  const context = useContext(DataCacheContext);
  if (!context) {
    throw new Error('useDataCache must be used within DataCacheProvider');
  }
  return context;
};

interface DataCacheProviderProps {
  children: ReactNode;
}

export const DataCacheProvider: React.FC<DataCacheProviderProps> = ({ children }) => {
  const { token, isAuthenticated, isLoading: authLoading } = useAuth();
  const { selectedTenantId } = useTenants();
  const getTokenFn = useCallback(() => token, [token]);
  const api = useApi(getTokenFn);

  const [cache, setCache] = useState<DataCache>({
    locations: [],
    eggs: [],
    resources: {},
    members: {},
    servers: {},
    serverDetails: {},
    wallet: {},
    auditLogs: {},
  });

  const [isLoading, setIsLoading] = useState(true);
  const [isReady, setIsReady] = useState(false);
  const [progress, setProgress] = useState(0);
  const loadRunRef = useRef(0);

  const resourceRequests = useRef<Record<string, number>>({});
  const refreshResources = useCallback(
    async (tenantId: string) => {
      const request = (resourceRequests.current[tenantId] ?? 0) + 1;
      resourceRequests.current[tenantId] = request;
      const run = loadRunRef.current;
      const resources = await api.tenants.resources(tenantId);
      if (loadRunRef.current === run && resourceRequests.current[tenantId] === request) {
        setCache((prev) => ({ ...prev, resources: { ...prev.resources, [tenantId]: resources } }));
      }
      return resources;
    },
    [api],
  );

  const loadData = useCallback(async () => {
    if (!isAuthenticated || authLoading || !selectedTenantId) {
      return;
    }

    const run = ++loadRunRef.current;
    const isCurrentRun = () => loadRunRef.current === run;

    setIsLoading(true);
    setIsReady(false);
    setProgress(0);

    // Only the server list is required before routing to a server page. Load
    // independent dashboard data alongside it, without putting it on the
    // critical path. Details are fetched by pages that actually need them.
    const background = [
      api.core.locations().then((res) => {
        if (isCurrentRun()) setCache((prev) => ({ ...prev, locations: res.items || [] }));
      }),
      api.core.eggs().then((res) => {
        if (isCurrentRun()) setCache((prev) => ({ ...prev, eggs: res.items || [] }));
      }),
      refreshResources(selectedTenantId),
      api.tenants.audit(selectedTenantId, 1, 50).then((auditLogs) => {
        if (isCurrentRun())
          setCache((prev) => ({ ...prev, auditLogs: { ...prev.auditLogs, [selectedTenantId]: auditLogs } }));
      }),
    ];
    void Promise.allSettled(background).then((results) => {
      results.forEach((result, index) => {
        if (result.status === 'rejected') console.error(`Failed to preload background data ${index}:`, result.reason);
      });
    });

    try {
      const serversRes = await api.servers.list(selectedTenantId);
      if (isCurrentRun()) {
        setCache((prev) => ({ ...prev, servers: { ...prev.servers, [selectedTenantId]: serversRes.items || [] } }));
      }
    } catch (error) {
      console.error('Failed to load servers:', error);
    } finally {
      if (isCurrentRun()) {
        setProgress(100);
        setIsReady(true);
        setIsLoading(false);
      }
    }
  }, [isAuthenticated, authLoading, selectedTenantId, api, refreshResources]);

  const refreshCache = useCallback(
    async (tenantId?: string) => {
      const targetTenantId = tenantId || selectedTenantId;
      if (!targetTenantId) return;

      // Reload data without showing the loading screen
      try {
        const [, members, servers, wallet, auditLogs] = await Promise.allSettled([
          refreshResources(targetTenantId),
          api.tenants.members(targetTenantId),
          api.servers.list(targetTenantId),
          api.wallet.get(targetTenantId),
          api.tenants.audit(targetTenantId, 1, 50),
        ]);

        setCache((prev) => {
          const updated = { ...prev };

          if (members.status === 'fulfilled') {
            updated.members = { ...prev.members, [targetTenantId]: members.value.items || [] };
          }
          if (servers.status === 'fulfilled') {
            updated.servers = { ...prev.servers, [targetTenantId]: servers.value.items || [] };
          }
          if (wallet.status === 'fulfilled') {
            updated.wallet = { ...prev.wallet, [targetTenantId]: wallet.value };
          }
          if (auditLogs.status === 'fulfilled') {
            updated.auditLogs = { ...prev.auditLogs, [targetTenantId]: auditLogs.value };
          }

          return updated;
        });
      } catch (error) {
        console.error('Failed to refresh cache:', error);
      }
    },
    [selectedTenantId, api, refreshResources],
  );

  const refreshServers = useCallback(
    async (tenantId: string) => {
      try {
        await Promise.all([
          api.servers.list(tenantId).then((serversRes) => {
            setCache((prev) => ({
              ...prev,
              servers: { ...prev.servers, [tenantId]: serversRes.items || [] },
            }));
          }),
          refreshResources(tenantId).catch((error) => console.error('Failed to refresh resources:', error)),
        ]);
      } catch (error) {
        console.error('Failed to refresh servers:', error);
      }
    },
    [api, refreshResources],
  );

  const refreshServerDetails = useCallback(
    async (tenantId: string, serverId: string) => {
      try {
        const details = await api.servers.details(tenantId, serverId);
        setCache((prev) => ({
          ...prev,
          serverDetails: {
            ...prev.serverDetails,
            [tenantId]: {
              ...prev.serverDetails[tenantId],
              [serverId]: details,
            },
          },
        }));
      } catch (error) {
        console.error('Failed to refresh server details:', error);
      }
    },
    [api],
  );

  useSSE({
    tenantIds: token && selectedTenantId ? [selectedTenantId] : [],
    onUpdate: (update) => {
      if (!update.tenantId || update.tenantId !== selectedTenantId) return;
      const tenantId = update.tenantId;
      if (update.type === 'server_updated') {
        const data = update.data;
        if (data?.id && data.lastActivity)
          setCache((prev) => ({
            ...prev,
            servers: {
              ...prev.servers,
              [tenantId]: (prev.servers[tenantId] ?? []).map((server) =>
                server.id === data.id ? { ...server, lastActivity: data.lastActivity } : server,
              ),
            },
          }));
      }
      if (update.type === 'resources_updated')
        void refreshResources(tenantId).catch((error) => console.error('Failed to refresh resource pool:', error));
      if (update.type === 'server_created' || update.type === 'server_deleted') void refreshServers(tenantId);
    },
  });

  // Trigger data load when auth and tenant are ready
  useEffect(() => {
    if (isAuthenticated && !authLoading && selectedTenantId) {
      void loadData();
    }
  }, [isAuthenticated, authLoading, selectedTenantId, loadData]);

  useEffect(() => {
    if (authLoading || isAuthenticated) return;
    loadRunRef.current++;
    setCache({
      locations: [],
      eggs: [],
      resources: {},
      members: {},
      servers: {},
      serverDetails: {},
      wallet: {},
      auditLogs: {},
    });
    setIsReady(false);
    setIsLoading(false);
  }, [authLoading, isAuthenticated]);

  // No tenant selected: release the loading gate so the no-tenant UI is reachable
  useEffect(() => {
    if (isAuthenticated && !authLoading && !selectedTenantId) {
      loadRunRef.current++;
      setIsLoading(false);
      setIsReady(true);
    }
  }, [isAuthenticated, authLoading, selectedTenantId]);

  const contextValue = useMemo<DataCacheContextValue>(
    () => ({
      cache,
      isLoading,
      isReady,
      refreshCache,
      refreshResources,
      refreshServers,
      refreshServerDetails,
    }),
    [cache, isLoading, isReady, refreshCache, refreshResources, refreshServers, refreshServerDetails],
  );

  // Show loading screen while loading
  if (isLoading && isAuthenticated) {
    return <LoadingScreen progress={progress} />;
  }

  return <DataCacheContext.Provider value={contextValue}>{children}</DataCacheContext.Provider>;
};
