import { useMemo } from 'react';
import { useApp } from '@/providers/AppProvider';
import { createTransport } from './transport';
export { buildUrl, parseErrorBody } from './transport';
export type { ApiError } from './transport';
export type * from './types';
import { createAuthApi } from './domains/auth';
import { createStoreApi } from './domains/store';
import { createRewardsApi } from './domains/rewards';
import { createAuthSessionsApi } from './domains/authSessions';
import { createAccountApi } from './domains/account';
import { createCoreApi } from './domains/core';
import { createTenantsApi } from './domains/tenants';
import { createWalletApi } from './domains/wallet';
import { createServersApi } from './domains/servers';
import { createAdminApi } from './domains/admin';
import { createHalloweenApi } from './domains/halloween';
import { createBillingApi } from './domains/billing';

/** Compose feature APIs over one transport. */
export function createApi(baseUrl: string, getToken: () => string | null) {
  const request = createTransport(baseUrl, getToken);
  return {
    auth: createAuthApi(request),
    admin: createAdminApi(request),
    store: createStoreApi(request),
    rewards: createRewardsApi(request),
    authSessions: createAuthSessionsApi(request),
    account: createAccountApi(request),
    core: createCoreApi(request),
    tenants: createTenantsApi(request),
    wallet: createWalletApi(request),
    servers: createServersApi(request),
    billing: createBillingApi(request),
    halloween: createHalloweenApi(request),
  };
}

export function useApi(getToken: () => string | null) {
  const { config } = useApp();
  const base = config.apiBaseUrl;
  const normalized = base.endsWith('/') ? base : base + '/';
  return useMemo(() => createApi(normalized, getToken), [normalized, getToken]);
}
