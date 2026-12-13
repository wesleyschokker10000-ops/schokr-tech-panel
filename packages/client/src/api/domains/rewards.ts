import type { ApiRequest } from '../transport';
import type { LeaderboardEntry, ReferralEntry, ReferralInfo, RewardsClaimResult, RewardsStatus } from '../types';

/** rewards HTTP endpoints; authentication and response handling are shared by the transport. */
export function createRewardsApi(request: ApiRequest) {
  return {
    status: (tenantId: string) => request<RewardsStatus>(`api/tenants/${tenantId}/rewards`),
    claim: (tenantId: string) =>
      request<RewardsClaimResult>(`api/tenants/${tenantId}/rewards/claim`, { method: 'POST' }),
    leaderboard: () => request<{ items: LeaderboardEntry[] }>('api/rewards/leaderboard'),
    referral: (tenantId: string) => request<ReferralInfo>(`api/tenants/${tenantId}/rewards/referral`),
    referrals: (tenantId: string) => request<{ items: ReferralEntry[] }>(`api/tenants/${tenantId}/rewards/referrals`),
  };
}
