import type { ApiRequest } from '../transport';
import type { AdminList } from './admin';
export interface WalletEntry {
  id: string;
  tenantId: string;
  teamName: string;
  owner: string;
  ownerId: string;
  amountCents: number;
  source: string;
  type: string;
  pocketId: string | null;
  operationId: string | null;
  reversedBy: string | null;
  description: string;
  createdAt: string;
}
export interface ReferralReview {
  id: string;
  username: string;
  email: string;
  createdAt: string;
  discordId: string | null;
  referrerId: string;
  referrer: string;
  referrerDiscordId: string | null;
  state: string;
  chainSize: number;
  sharedSignupIpAccounts: number;
  reviewReason: string | null;
  referrerCreditsCents: number | null;
  referredCreditsCents: number | null;
}
export interface ManagedTeam {
  id: string;
  name: string;
  packageId: string;
  ownerUserId: string;
  creditsCents: number;
  owner: string;
  email: string;
  servers: number;
  members: number;
}
export interface TeamDetail {
  team: { id: string; name: string; packageId: string; ownerUserId: string };
  members: { userId: string; role: string; username: string; email: string }[];
  roles: {
    id: string;
    name: string;
    description: string;
    permissions: string | string[];
    serverIds: string | string[];
    dashboardSections: string | string[];
  }[];
}
export interface AdminPurchase {
  id: string;
  tenantId: string;
  teamName: string;
  owner: string;
  ownerId: string;
  amountUsdCents: number;
  currency: string | null;
  creditsCents: number;
  status: string;
  stripeSessionId: string | null;
  stripePaymentIntentId: string | null;
  createdAt: string;
  completedAt: string | null;
}
export interface AdminSubscription {
  id: string;
  name: string;
  ownerUserId: string;
  owner: string;
  email: string;
  packageId: string;
  status: string | null;
  paidUntil: string | null;
  cancelAtPeriodEnd: boolean | number | null;
  manualOverride: boolean | number;
  subscriptionId: string | null;
  updatedAt: string | null;
  graceStartedAt: string | null;
  graceUntil: string | null;
  plusLocationServers: number;
  plus: boolean;
}
export interface AdminSubscriptionDetail {
  team: { id: string; name: string; ownerUserId: string; packageId: string; stripeCustomerId: string | null };
  subscription: {
    tenantId: string;
    subscriptionId: string | null;
    status: string;
    paidUntil: string | null;
    cancelAtPeriodEnd: boolean | number;
    manualOverride: boolean | number;
    checkoutSessionId: string | null;
    updatedAt: string;
  } | null;
  plan: { plus: boolean; status: string; paidUntil: string | null; cancelAtPeriodEnd: boolean; benefits: unknown };
  grace: {
    active: boolean;
    graceUntil: string | null;
    expired: boolean;
    servers: Array<{
      id: string;
      name: string;
      locationId: number;
      locationName: string;
      plusLocationSuspended: boolean | number;
    }>;
  };
  stripe: { status: string; cancelAtPeriodEnd: boolean; currentPeriodEnd: string | null } | null;
  configured: boolean;
}
export interface PlatformControl {
  id: string;
  feature: string;
  scope: string;
  paused: boolean | number;
  message: string;
  reason: string;
  revision: string;
  actorId: string;
  updatedAt: string;
}
export interface Controls {
  items: PlatformControl[];
  features: string[];
  locations: { id: number; name: string }[];
}
export function createAdminOperationsApi(request: ApiRequest) {
  function post<T>(path: string, data: unknown) {
    return request<T>(`api/admin/${path}`, { method: 'POST', body: JSON.stringify(data) });
  }
  function list<T>(path: string, page: number, q: string, extra: Record<string, string> = {}) {
    return request<AdminList<T> & { sources?: string[] }>(
      `api/admin/${path}?${new URLSearchParams({ page: String(page), q, ...extra })}`,
    );
  }
  return {
    walletHistory: (page: number, q: string, source: string, team: string) =>
      list<WalletEntry>('wallet/history', page, q, { source, team }),
    walletReverse: (id: string, reason: string) => post(`wallet/history/${id}/reverse`, { reason }),
    referrals: (page: number, q: string, state: string) => list<ReferralReview>('referrals', page, q, { state }),
    referralReview: (id: string, decision: string, reason: string) =>
      post<{ awarded: boolean }>(`referrals/${id}/review`, { decision, reason }),
    teams: (page: number, q: string) =>
      request<
        AdminList<ManagedTeam> & {
          packages: Record<string, { memoryMb: number; diskMb: number; cpuPercent: number; serverSlots: number }>;
        }
      >(`api/admin/teams?${new URLSearchParams({ page: String(page), q })}`),
    team: (id: string) => request<TeamDetail>(`api/admin/teams/${id}`),
    teamPackage: (id: string, packageId: string, reason: string) => post(`teams/${id}/package`, { packageId, reason }),
    teamOwner: (id: string, email: string, reason: string) => post(`teams/${id}/owner`, { email, reason }),
    teamMember: (id: string, email: string, role: string, reason: string) =>
      post(`teams/${id}/member`, { email, role, reason }),
    teamRemove: (id: string, userId: string, reason: string) => post(`teams/${id}/member/remove`, { userId, reason }),
    teamLimit: (id: string, maxTenants: number | null, reason: string) =>
      post(`directory/users/${id}/team-limit`, { maxTenants, reason }),
    purchases: (page: number, q: string, state: string) => list<AdminPurchase>('billing/purchases', page, q, { state }),
    subscriptions: (page: number, q: string, state: string) =>
      list<AdminSubscription>('billing/subscriptions', page, q, { state }),
    subscription: (tenantId: string) => request<AdminSubscriptionDetail>(`api/admin/billing/subscriptions/${tenantId}`),
    setTeamPlan: (
      tenantId: string,
      plan: 'plus' | 'free',
      days: number | undefined,
      reason: string,
      cancelStripe: boolean,
    ) => post(`billing/subscriptions/${tenantId}/plan`, { plan, days, reason, cancelStripe }),
    cancelSubscription: (tenantId: string, when: 'now' | 'period_end', reason: string) =>
      post(`billing/subscriptions/${tenantId}/cancel`, { when, reason }),
    syncSubscription: (tenantId: string, reason: string) => post(`billing/subscriptions/${tenantId}/sync`, { reason }),
    retryPurchase: (id: string, reason: string) => post(`billing/purchases/${id}/retry`, { reason }),
    controls: () => request<Controls>('api/admin/controls'),
    saveControl: (data: {
      feature: string;
      scope: string;
      paused: boolean;
      message: string;
      reason: string;
      revision: string | null;
    }) => post('controls', data),
  };
}
