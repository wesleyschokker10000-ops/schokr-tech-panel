import { HiddenPumpkin } from '@/components/halloween/HiddenPumpkin';
import { LoadingCards } from '@/components/ui/Skeleton';
import { EmptyState } from '@/components/ui/EmptyState';
import React from 'react';
import { useAuth } from '@/providers/AuthProvider';
import { useApp } from '@/providers/AppProvider';
import { useTenants } from '@/providers/TenantProvider';
import { useApi } from '@/api/client';
import { useAlert } from '@/components/ui/Alert';
import { Card } from '@/components/ui/Card';
import Modal from '@/components/ui/Modal';
import { Tabs, TabsContent } from '@/components/ui/Tabs';
import { useSSE, type SSEUpdate } from '@/hooks/useSSE';
import { usePathSection } from '@/hooks/usePathSection';
import { CopyToClipboard } from '@/components/ui/CopyToClipboard';
import { formatCredits } from '@/utils/format';
import { AfkExperience } from '@/components/rewards/AfkExperience';
import { ServerPageCrumb } from '@/pages/server/ServerPageCrumb';
import { LeaderboardBoard } from '@/components/profile/LeaderboardBoard';
import { DailyRewardsCalendar } from '@/components/rewards/DailyRewardsCalendar';
import type { LeaderboardEntry } from '@/api/client';

function buildApiUrl(baseUrl: string, path: string) {
  if (baseUrl.startsWith('/')) {
    const normalized = baseUrl.endsWith('/') ? baseUrl : baseUrl + '/';
    return normalized + path.replace(/^\//, '');
  }
  return new URL(path, baseUrl).toString();
}

/** Payload delivered by the cap.js widget callback (string token or object wrapper). */
interface CapTokenDetail {
  token?: unknown;
}
interface CapVerifyPayload extends CapTokenDetail {
  detail?: CapTokenDetail | null;
}
/** Globals the cap.js widget invokes via attribute-configured callback names. */
type CapWindow = Window &
  typeof globalThis & {
    onAfkCapVerify?: (payload: string | CapVerifyPayload | null | undefined) => void;
    onAfkCapSolve?: (event: { detail?: CapTokenDetail | null } | null | undefined) => void;
  };

export const RewardsPage: React.FC = () => {
  const { token } = useAuth();
  const { config } = useApp();
  const { selectedTenantId, tenants } = useTenants();
  const getToken = React.useCallback(() => token, [token]);
  const api = useApi(getToken);
  const { notify } = useAlert();
  const [afkSessionActive, setAfkSessionActive] = React.useState(false);

  const { section, meta: sectionMeta } = usePathSection(
    {
      daily: { title: 'Daily Rewards', description: 'Claim your daily credits and build your streak.' },
      afk: { title: 'AFK', description: 'Earn credits passively while this tab stays open.' },
      leaderboard: { title: 'Leaderboard', description: 'See the top teams by total credits.' },
      referrals: { title: 'Referrals', description: 'Invite others and earn credits when they link Discord.' },
    },
    'daily',
  );
  const [loading, setLoading] = React.useState(true);

  const [daily, setDaily] = React.useState<{
    canClaim: boolean;
    lastClaimISO?: string | null;
    currentStreak: number;
    nextStreak: number;
    baseRewardCents: number;
    streakBonusCents: number;
    totalRewardCents: number;
  } | null>(null);
  const [afk, setAfk] = React.useState<{
    plusMultiplier?: number;
    activeCount: number;
    ratePerMinuteCents: number;
    partyMultiplier: number;
    estimatedPerMinuteCents: number;
  } | null>(null);
  const [claiming, setClaiming] = React.useState(false);

  const [afkCapToken, setAfkCapToken] = React.useState<string | null>(null);
  const afkCapEnabled = Boolean(config.cap?.enabled && config.cap?.widgetApiEndpoint);

  const [leaders, setLeaders] = React.useState<LeaderboardEntry[] | null>(null);
  const [leadersLoading, setLeadersLoading] = React.useState(false);

  const [referralData, setReferralData] = React.useState<{
    referralCode: string;
    referralLink: string;
    totalReferred: number;
    totalEarnedCents: number;
  } | null>(null);
  const [referrals, setReferrals] = React.useState<
    Array<{
      id: string;
      referredUserId: string;
      referredTenantId: string;
      referredName: string;
      referredTenantName: string;
      referrerCreditsCents: number;
      referredCreditsCents: number;
      createdAt: string;
    }>
  >([]);
  const [referralsLoading, setReferralsLoading] = React.useState(false);

  const loadStatus = React.useCallback(async () => {
    if (!selectedTenantId) return;
    setLoading(true);
    try {
      const res = await api.rewards.status(selectedTenantId);
      setDaily(res.daily);
      setAfk(res.afk);
    } catch (e) {
      notify({
        type: 'error',
        title: 'Failed to load rewards',
        description: (e as Error)?.message || 'Please try again',
      });
    } finally {
      setLoading(false);
    }
  }, [api, selectedTenantId, notify]);

  React.useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  // Subscribe to SSE updates for AFK stats
  const handleAFKUpdate = React.useCallback(
    (update: SSEUpdate) => {
      if (update.type === 'afk_stats' && (!update.tenantId || update.tenantId === selectedTenantId)) {
        setAfk((previous) => ({
          ...update.data,
          plusMultiplier: previous?.plusMultiplier || 1,
          ratePerMinuteCents: Math.round(update.data.ratePerMinuteCents * (previous?.plusMultiplier || 1)),
          estimatedPerMinuteCents: Math.round(update.data.estimatedPerMinuteCents * (previous?.plusMultiplier || 1)),
        }));
      }
    },
    [selectedTenantId],
  );

  useSSE({
    tenantIds: selectedTenantId ? [selectedTenantId] : [],
    onUpdate: handleAFKUpdate,
  });

  React.useEffect(() => {
    if (section !== 'afk') {
      setAfkCapToken(null);
      setAfkSessionActive(false);
      return;
    }
    if (!afkCapEnabled) return;

    const endpoint = String(config.cap?.widgetApiEndpoint || '').replace(/\/+$/, '') + '/';
    const scriptUrl = String(config.cap?.scriptUrl || 'https://unpkg.com/@cap.js/widget@0.1.56/cap.min.js');
    if (!endpoint) return;

    let cancelled = false;
    let mountTimer: number | undefined;

    const capWindow = window as CapWindow;
    capWindow.onAfkCapVerify = (payload) => {
      if (typeof payload === 'string' && payload) {
        setAfkCapToken(payload);
        return;
      }
      // Only the empty string reaches here as a string; property access on it yields undefined.
      const record = typeof payload === 'string' ? undefined : payload;
      const capToken = record?.token || record?.detail?.token;
      if (typeof capToken === 'string' && capToken) setAfkCapToken(capToken);
    };
    capWindow.onAfkCapSolve = (event) => {
      const capToken = event?.detail?.token;
      if (typeof capToken === 'string' && capToken) setAfkCapToken(capToken);
    };

    const renderIntoMount = (mount: HTMLElement) => {
      mount.innerHTML = '';
      const widget = document.createElement('cap-widget');
      widget.setAttribute('data-cap-api-endpoint', endpoint);
      widget.setAttribute('data-cap-callback', 'onAfkCapVerify');
      widget.setAttribute('onsolve', 'onAfkCapSolve(event)');
      widget.setAttribute('data-cap-theme', 'light');
      widget.addEventListener('solve', (event: Event) => {
        const capToken = (event as CustomEvent<CapTokenDetail | null>)?.detail?.token;
        if (typeof capToken === 'string' && capToken) setAfkCapToken(capToken);
      });
      widget.addEventListener('cap-verified', (event: Event) => {
        const capToken = (event as CustomEvent<CapTokenDetail | null>)?.detail?.token;
        if (typeof capToken === 'string' && capToken) setAfkCapToken(capToken);
      });
      mount.appendChild(widget);
    };

    const waitForMountAndRender = (attempt = 0) => {
      if (cancelled) return;
      const mount = document.getElementById('afk-cap-widget-modal');
      if (!mount) {
        if (attempt < 40) {
          mountTimer = window.setTimeout(() => waitForMountAndRender(attempt + 1), 100);
        }
        return;
      }
      renderIntoMount(mount);
    };

    const existing = document.querySelector('script[data-cap-afk="1"]') as HTMLScriptElement | null;
    if (existing) {
      if (window.customElements?.get?.('cap-widget')) {
        waitForMountAndRender();
      } else {
        existing.addEventListener('load', () => waitForMountAndRender(), { once: true });
      }
      return () => {
        cancelled = true;
        if (mountTimer) window.clearTimeout(mountTimer);
        if (capWindow.onAfkCapVerify) delete capWindow.onAfkCapVerify;
        if (capWindow.onAfkCapSolve) delete capWindow.onAfkCapSolve;
      };
    }

    const script = document.createElement('script');
    script.src = scriptUrl;
    script.async = true;
    script.defer = true;
    script.setAttribute('data-cap-afk', '1');
    script.addEventListener('load', () => waitForMountAndRender(), { once: true });
    document.head.appendChild(script);

    return () => {
      cancelled = true;
      if (mountTimer) window.clearTimeout(mountTimer);
      if (capWindow.onAfkCapVerify) delete capWindow.onAfkCapVerify;
      if (capWindow.onAfkCapSolve) delete capWindow.onAfkCapSolve;
    };
  }, [section, afkCapEnabled, config.cap?.widgetApiEndpoint, config.cap?.scriptUrl]);

  // Handle AFK section active/inactive with heartbeat
  React.useEffect(() => {
    if (!selectedTenantId) return;
    if (section !== 'afk') {
      setAfkSessionActive(false);
      fetch(buildApiUrl(config.apiBaseUrl, `/api/tenants/${selectedTenantId}/rewards/afk/stop`), {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => {});
      return;
    }

    if (afkCapEnabled && !afkCapToken) {
      return;
    }

    let alive = true;
    void (async () => {
      try {
        const res = await fetch(buildApiUrl(config.apiBaseUrl, `/api/tenants/${selectedTenantId}/rewards/afk/start`), {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(afkCapEnabled ? { capToken: afkCapToken } : {}),
        });
        if (!alive) return;
        if (res.ok) {
          setAfkSessionActive(true);
          return;
        }
        setAfkSessionActive(false);
        const body = (await res.json().catch(() => ({}))) as { error?: unknown } | null;
        notify({
          type: 'error',
          title: 'AFK start failed',
          description: String(body?.error || 'Failed to start AFK session'),
        });
      } catch {
        if (alive) setAfkSessionActive(false);
      }
    })();

    // Send heartbeat every 30 seconds to keep presence alive
    const heartbeatInterval = window.setInterval(() => {
      fetch(buildApiUrl(config.apiBaseUrl, `/api/tenants/${selectedTenantId}/rewards/afk/heartbeat`), {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => {});
    }, 30000);

    return () => {
      alive = false;
      setAfkSessionActive(false);
      clearInterval(heartbeatInterval);
      fetch(buildApiUrl(config.apiBaseUrl, `/api/tenants/${selectedTenantId}/rewards/afk/stop`), {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => {});
    };
  }, [section, selectedTenantId, token, afkCapEnabled, afkCapToken, notify, config.apiBaseUrl]);

  const handleClaim = async () => {
    if (!selectedTenantId || !daily?.canClaim) return;
    setClaiming(true);
    try {
      const result = await api.rewards.claim(selectedTenantId);
      const creditsEarned = formatCredits(result.totalRewardCents || daily.totalRewardCents);
      const streakBonus = result.streakBonusCents || 0;
      const message =
        streakBonus > 0
          ? `${creditsEarned} credits earned (${formatCredits(result.baseRewardCents)} base + ${formatCredits(streakBonus)} streak bonus)!`
          : `${creditsEarned} credits added to your team.`;
      notify({ type: 'success', title: 'Claimed!', description: message });
      await loadStatus();
    } catch (e) {
      notify({ type: 'error', title: 'Claim failed', description: (e as Error)?.message || 'Please try tomorrow' });
    } finally {
      setClaiming(false);
    }
  };

  const loadLeaders = React.useCallback(async () => {
    try {
      setLeadersLoading(true);
      const r = await api.rewards.leaderboard();
      setLeaders(r.items);
    } catch (e) {
      notify({
        type: 'error',
        title: 'Failed to load leaderboard',
        description: (e as Error)?.message || 'Please try again',
      });
    } finally {
      setLeadersLoading(false);
    }
  }, [api, notify]);

  React.useEffect(() => {
    if (section === 'leaderboard') void loadLeaders();
  }, [section, loadLeaders]);

  const loadReferralData = React.useCallback(async () => {
    if (!selectedTenantId) return;
    try {
      setReferralsLoading(true);
      const [data, list] = await Promise.all([
        api.rewards.referral(selectedTenantId),
        api.rewards.referrals(selectedTenantId),
      ]);
      setReferralData(data);
      setReferrals(list.items);
    } catch (e) {
      notify({
        type: 'error',
        title: 'Failed to load referral data',
        description: (e as Error)?.message || 'Please try again',
      });
    } finally {
      setReferralsLoading(false);
    }
  }, [api, selectedTenantId, notify]);

  React.useEffect(() => {
    if (section === 'referrals') void loadReferralData();
  }, [section, loadReferralData]);

  if (!selectedTenantId) {
    return (
      <div className="space-y-4">
        <h1 className="text-xl font-semibold text-neutral-900 dark:text-neutral-100">Rewards</h1>
        <p className="text-sm text-neutral-600 dark:text-neutral-400">Select a team to access rewards.</p>
      </div>
    );
  }

  const referralLink = referralData?.referralLink ?? '';

  const isOwner = tenants.find((tenant) => tenant.id === selectedTenantId)?.role === 'owner';

  return (
    <div className="space-y-6">
      <ServerPageCrumb group="Wallet" section={sectionMeta.title} />
      <div className="flex flex-col gap-1 pb-4">
        <h1 className="text-xl font-semibold text-neutral-900 dark:text-neutral-100">{sectionMeta.title}</h1>
        <p className="text-sm text-neutral-600 dark:text-neutral-400">{sectionMeta.description}</p>
      </div>

      <Tabs defaultValue="daily" value={section} className="w-full">
        <TabsContent value="daily">
          {loading ? (
            <LoadingCards label="Loading rewards…" count={6} />
          ) : daily ? (
            <DailyRewardsCalendar daily={daily} claiming={claiming} onClaim={handleClaim} isOwner={isOwner} />
          ) : (
            <EmptyState embedded title="Nothing to claim yet" />
          )}
        </TabsContent>

        <TabsContent value="afk">
          {loading ? (
            <LoadingCards label="Loading rewards…" count={6} />
          ) : (
            <AfkExperience
              stats={afk}
              connected={afkSessionActive}
              verificationPending={afkCapEnabled && !afkCapToken}
            />
          )}
        </TabsContent>

        <TabsContent value="leaderboard">
          <HiddenPumpkin id="dusk" className="ml-auto mt-2 flex" />
          {leadersLoading ? (
            <LoadingCards label="Loading rewards…" count={6} />
          ) : leaders && leaders.length > 0 ? (
            <LeaderboardBoard leaders={leaders} />
          ) : (
            <EmptyState embedded title="No rankings yet" />
          )}
        </TabsContent>

        <TabsContent value="referrals">
          {referralsLoading ? (
            <LoadingCards label="Loading rewards…" count={6} />
          ) : (
            <div className="space-y-6">
              {/* Referral Link Card */}
              <Card className="border-none">
                <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 p-5 bg-white dark:bg-neutral-900/40">
                  <div className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 mb-2">
                    Your referral link
                  </div>
                  <div className="text-sm text-neutral-600 dark:text-neutral-400 mb-4">
                    Share this link to earn 50 credits per referral. New users get 100 credits when they link Discord
                    within 48 hours.
                  </div>
                  {referralData && (
                    <div className="space-y-4">
                      <div className="flex items-center gap-2 p-4 rounded-lg bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800">
                        <code
                          className="flex-1 min-w-0 text-sm text-neutral-900 dark:text-neutral-100 truncate"
                          style={{ fontFamily: 'IBM Plex Mono' }}
                        >
                          {referralLink}
                        </code>
                        <CopyToClipboard value={referralLink} />
                      </div>

                      <div className="grid grid-cols-2 gap-4 pt-4 border-t border-neutral-200 dark:border-neutral-800">
                        <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 p-4 bg-neutral-50/60 dark:bg-neutral-900">
                          <div className="text-[11px] text-neutral-500 dark:text-neutral-400 tracking-tight">
                            Total referred
                          </div>
                          <div className="text-2xl font-semibold text-neutral-900 dark:text-neutral-100 mt-1">
                            {referralData.totalReferred}
                          </div>
                        </div>
                        <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 p-4 bg-neutral-50/60 dark:bg-neutral-900">
                          <div className="text-[11px] text-neutral-500 dark:text-neutral-400 tracking-tight">
                            Total earned
                          </div>
                          <div className="text-2xl font-semibold text-neutral-900 dark:text-neutral-100 mt-1">
                            {formatCredits(referralData.totalEarnedCents)} cr
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </Card>

              <Card className="border-none">
                <div className="relative isolate overflow-hidden rounded-lg border border-neutral-200 bg-neutral-100 p-0.5 dark:border-neutral-800 dark:bg-neutral-900/40">
                  <div className="overflow-hidden">
                    <table className="min-w-full">
                      <colgroup>
                        <col style={{ width: '35%' }} />
                        <col style={{ width: '25%' }} />
                        <col style={{ width: '20%' }} />
                        <col style={{ width: '20%' }} />
                      </colgroup>
                      <thead className="bg-neutral-100 dark:bg-transparent">
                        <tr>
                          <th className="px-6 py-2 text-left text-xs font-medium text-neutral-500 dark:text-neutral-400 tracking-tight">
                            Referred user
                          </th>
                          <th className="pl-3 pr-6 py-2 text-left text-xs font-medium text-neutral-500 dark:text-neutral-400 tracking-tight">
                            Team
                          </th>
                          <th className="pl-3 pr-6 py-2 text-left text-xs font-medium text-neutral-500 dark:text-neutral-400 tracking-tight">
                            You earned
                          </th>
                          <th className="pl-3 pr-6 py-2 text-left text-xs font-medium text-neutral-500 dark:text-neutral-400 tracking-tight">
                            Date
                          </th>
                        </tr>
                      </thead>
                    </table>
                    <div className="mt-0.5 rounded-md border border-neutral-200 dark:border-neutral-800 overflow-hidden dark:bg-neutral-900">
                      {referrals.length === 0 ? (
                        <EmptyState embedded title="No referrals yet"></EmptyState>
                      ) : (
                        <table className="min-w-full">
                          <colgroup>
                            <col style={{ width: '35%' }} />
                            <col style={{ width: '25%' }} />
                            <col style={{ width: '20%' }} />
                            <col style={{ width: '20%' }} />
                          </colgroup>
                          <tbody className="bg-white dark:bg-neutral-900/50 divide-y divide-neutral-200 dark:divide-neutral-700">
                            {referrals.map((ref) => (
                              <tr
                                key={ref.id}
                                className="hover:bg-neutral-50 dark:hover:bg-neutral-800/50 transition-colors"
                              >
                                <td className="px-6 py-4 whitespace-nowrap">
                                  <div className="text-sm font-medium text-neutral-900 dark:text-neutral-100">
                                    {ref.referredName}
                                  </div>
                                </td>
                                <td className="pl-3 pr-6 py-4 whitespace-nowrap">
                                  <div className="text-sm text-neutral-600 dark:text-neutral-400">
                                    {ref.referredTenantName}
                                  </div>
                                </td>
                                <td className="pl-3 pr-6 py-4 whitespace-nowrap">
                                  <div className="text-sm font-medium text-neutral-900 dark:text-neutral-100">
                                    {formatCredits(ref.referrerCreditsCents)} cr
                                  </div>
                                </td>
                                <td className="pl-3 pr-6 py-4 whitespace-nowrap">
                                  <div className="text-sm text-neutral-600 dark:text-neutral-400">
                                    {new Date(ref.createdAt).toLocaleDateString()}
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </div>
                  </div>
                </div>
              </Card>
            </div>
          )}
          <HiddenPumpkin id="midnight" className="ml-auto mt-2 flex" />
        </TabsContent>
      </Tabs>

      <Modal
        open={section === 'afk' && afkCapEnabled && !afkCapToken}
        onClose={() => {}}
        closable={false}
        title="Verify to Start AFK"
        subtitle="Complete the challenge before your AFK session can start."
        className="max-w-[560px]"
      >
        <div className="space-y-4">
          <p className="text-sm text-neutral-600 dark:text-neutral-300">
            You will stay disconnected until the security challenge is completed.
          </p>
          <div id="afk-cap-widget-modal" />
        </div>
      </Modal>
    </div>
  );
};

export default RewardsPage;
