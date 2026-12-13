import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from '@/providers/AuthProvider';
import { ErrorBoundary } from '@/app/error-boundary';
import React, { Suspense, lazy } from 'react';
import { useTenants } from '@/providers/TenantProvider';
import { useRoleAccess } from '@/providers/RoleAccessProvider';
import { useDataCache } from '@/providers/DataCacheProvider';
import { useApi } from '@/api/client';
import { HalloweenDecorations } from '@/components/halloween/HalloweenDecorations';
import Navbar from '@/components/Navbar';
import { PlusLocationGraceNotice } from '@/components/PlusLocationGraceNotice';
import { ServerSidebar } from '@/components/ServerSidebar';
import { TeamSidebar } from '@/components/TeamSidebar';
import { AdminSidebar } from '@/components/AdminSidebar';
import { useAdminAccess } from '@/providers/AdminProvider';
import { isFeatureVisible, useProduct } from '@/providers/AppProvider';
import { FinanceSidebar } from '@/components/FinanceSidebar';
import NotFound from './app/not-found';
import { PageSkeleton, Skeleton, routeLoadingLayout } from '@/components/ui/Skeleton';

// Lazy load pages for code splitting
const LoginPage = lazy(() => import('@/pages/Login'));
const HomePage = lazy(() => import('@/pages/home').then((m) => ({ default: m.HomePage })));
const DashboardPage = lazy(() => import('@/pages/Dashboard').then((m) => ({ default: m.DashboardPage })));
const ServerRoutes = lazy(() => import('@/pages/server').then((m) => ({ default: m.ServerRoutes })));
const InstallingPage = lazy(() => import('@/pages/server/Installing').then((m) => ({ default: m.InstallingPage })));
const AccountPage = lazy(() => import('@/pages/Account').then((m) => ({ default: m.AccountPage })));
const WalletPage = lazy(() => import('@/pages/Wallet').then((m) => ({ default: m.WalletPage })));
const StorePage = lazy(() => import('@/pages/Store'));
const BillingPage = lazy(() => import('@/pages/Billing').then((m) => ({ default: m.BillingPage })));
const PlanPage = lazy(() => import('@/pages/Plan'));
const TeamSnapshotsPage = lazy(() => import('@/pages/TeamSnapshots'));
const TeamPage = lazy(() => import('@/pages/Team'));
const AdminPage = lazy(() => import('@/pages/admin'));
const HalloweenPage = lazy(() => import('@/pages/Halloween'));
const RewardsPage = lazy(() => import('@/pages/Rewards'));

function PageLoadingFallback() {
  const { pathname } = useLocation();
  return <PageSkeleton layout={routeLoadingLayout(pathname)} />;
}

function Layout() {
  const { token } = useAuth();
  const { selectedTenantId } = useTenants();
  const { cache } = useDataCache();
  const location = useLocation();
  const [serverName, setServerName] = React.useState<string>('');

  // Detect if we're on a server page
  const serverMatch = React.useMemo(() => location.pathname.match(/^\/server\/([^/]+)/), [location.pathname]);
  const isServerPage = !!serverMatch && !location.pathname.includes('/installing');
  const serverId = serverMatch?.[1] || null;
  const isTeamPage = location.pathname === '/team' || location.pathname.startsWith('/team/');
  const { allowed: adminAllowed } = useAdminAccess();
  const isAdminPage = adminAllowed && (location.pathname === '/admin' || location.pathname.startsWith('/admin/'));
  const isFinancePage = location.pathname === '/billing' || location.pathname.startsWith('/billing/');

  // Fetch server name when on server page
  const getTokenFn = React.useCallback(() => token, [token]);
  const api = useApi(getTokenFn);

  const cachedServers = cache.servers[selectedTenantId ?? ''];

  React.useEffect(() => {
    if (!isServerPage || !serverId || !selectedTenantId) {
      setServerName('');
      return;
    }

    // Resolve the display name from the DataCache server list when possible so
    // navigating between server pages does not refetch the full tenant list.
    const cached = cachedServers?.find((s) => s.id === serverId);
    if (cached) {
      setServerName(cached.name || serverId);
      return;
    }

    void (async () => {
      try {
        const res = await api.servers.list(selectedTenantId);
        const server = res.items?.find((s) => s.id === serverId);
        setServerName(server?.name || serverId);
      } catch {
        setServerName(serverId);
      }
    })();
  }, [isServerPage, serverId, selectedTenantId, api, cachedServers]);

  return (
    <ErrorBoundary>
      <div className="relative flex flex-1 flex-col bg-white dark:bg-neutral-950">
        <HalloweenDecorations />
        {/* Sticky top navbar — always visible */}
        <Navbar />
        <PlusLocationGraceNotice />

        {isAdminPage ? (
          <div className="flex flex-col md:flex-row flex-1">
            <AdminSidebar />
            <main className="min-w-0 flex-1 px-4 py-6 md:px-8 md:py-8">
              <Outlet />
            </main>
          </div>
        ) : isServerPage ? (
          /* Server pages: sidebar on left + scrollable content on right */
          <div className="flex flex-col md:flex-row flex-1">
            {serverId ? (
              <ServerSidebar serverId={serverId} serverName={serverName || serverId} />
            ) : (
              <div className="w-52 shrink-0 flex items-center justify-center py-8">
                <Skeleton className="h-8 w-40" />
              </div>
            )}
            <main className="min-w-0 flex-1 px-4 py-6 md:px-8 md:py-8">
              <Outlet />
            </main>
          </div>
        ) : isTeamPage ? (
          <div className="flex flex-col md:flex-row flex-1">
            <TeamSidebar />
            <main className="min-w-0 flex-1 px-4 py-6 md:px-8 md:py-8">
              <Outlet />
            </main>
          </div>
        ) : isFinancePage ? (
          <div className="flex flex-col md:flex-row flex-1">
            <FinanceSidebar />
            <main className="min-w-0 flex-1 px-4 py-6 md:px-8 md:py-8">
              <Outlet />
            </main>
          </div>
        ) : (
          /* Main pages: centered, max-width aligned with navbar */
          <main className="flex-1 w-full max-w-screen-xl mx-auto px-4 py-6 sm:px-8 sm:py-10">
            <Outlet />
          </main>
        )}
      </div>
    </ErrorBoundary>
  );
}

function PrivateRoute() {
  const { isAuthenticated, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return (
      <div className="w-full p-6">
        <PageSkeleton layout={routeLoadingLayout(location.pathname)} />
      </div>
    );
  }

  if (!isAuthenticated) {
    const returnTo = location.pathname + location.search + location.hash;
    // Client-side redirect to the React auth page (passes destination as query param)
    return <Navigate to={'/login?from=' + encodeURIComponent(returnTo)} replace />;
  }
  return <Outlet />;
}

function AdminRoute() {
  const { allowed, loading } = useAdminAccess();
  if (loading) return <PageLoadingFallback />;
  return allowed ? (
    <Suspense fallback={<PageLoadingFallback />}>
      <AdminPage />
    </Suspense>
  ) : (
    <Navigate to="/" replace />
  );
}
export function AppRoutes() {
  const { can, isLoading: accessLoading } = useRoleAccess();
  const product = useProduct();
  const allow = (check: boolean) => accessLoading || check;
  const rewardsEnabled = isFeatureVisible(product, 'dailyRewards') || isFeatureVisible(product, 'referrals');
  const halloweenEnabled = isFeatureVisible(product, 'halloween');
  return (
    <Routes>
      <Route
        path="login"
        element={
          <Suspense fallback={<PageLoadingFallback />}>
            <LoginPage />
          </Suspense>
        }
      />
      <Route
        path="register"
        element={
          <Suspense fallback={<PageLoadingFallback />}>
            <LoginPage />
          </Suspense>
        }
      />

      {/* App routes with navbar/layout */}
      <Route element={<Layout />}>
        <Route element={<PrivateRoute />}>
          <Route
            index
            element={
              <Suspense fallback={<PageLoadingFallback />}>
                <HomePage />
              </Suspense>
            }
          />
          <Route
            path="servers"
            element={
              <Suspense fallback={<PageLoadingFallback />}>
                <DashboardPage />
              </Suspense>
            }
          />
          <Route
            path="halloween"
            element={
              halloweenEnabled ? (
                <Suspense fallback={<PageLoadingFallback />}>
                  <HalloweenPage />
                </Suspense>
              ) : (
                <Navigate to="/servers" replace />
              )
            }
          />
          <Route path="admin/*" element={<AdminRoute />} />
          <Route path="dashboard" element={<Navigate to="/servers" replace />} />
          <Route
            path="server/:serverId/installing"
            element={
              allow(can('servers:view')) ? (
                <Suspense fallback={<PageLoadingFallback />}>
                  <InstallingPage />
                </Suspense>
              ) : (
                <Navigate to="/servers" replace />
              )
            }
          />
          <Route
            path="server/:serverId/*"
            element={
              allow(can('servers:view')) ? (
                <Suspense fallback={<PageLoadingFallback />}>
                  <ServerRoutes />
                </Suspense>
              ) : (
                <Navigate to="/servers" replace />
              )
            }
          />
          <Route
            path="billing/plan"
            element={allow(can('billing:view')) ? <PlanPage /> : <Navigate to="/servers" replace />}
          />
          <Route
            path="billing/invoices"
            element={allow(can('billing:view')) ? <PlanPage /> : <Navigate to="/servers" replace />}
          />
          <Route
            path="team/snapshots"
            element={allow(can('servers:snapshots')) ? <TeamSnapshotsPage /> : <Navigate to="/team" replace />}
          />
          <Route
            path="billing"
            element={
              allow(can('billing:view') || can('wallet:view')) ? (
                <Navigate to={can('billing:view') ? '/billing/plan' : '/billing/credits/overview'} replace />
              ) : (
                <Navigate to="/servers" replace />
              )
            }
          />
          <Route
            path="billing/credits"
            element={
              allow(can('wallet:view')) ? (
                <Navigate to="/billing/credits/overview" replace />
              ) : (
                <Navigate to={can('billing:view') ? '/billing/balance/buy' : '/servers'} replace />
              )
            }
          />
          <Route path="billing/credits/transactions" element={<Navigate to="/billing/credits/overview" replace />} />
          <Route path="billing/credits/settings" element={<Navigate to="/account" replace />} />
          <Route
            path="billing/credits/:section"
            element={
              allow(can('wallet:view')) ? (
                <Suspense fallback={<PageLoadingFallback />}>
                  <WalletPage />
                </Suspense>
              ) : (
                <Navigate to="/servers" replace />
              )
            }
          />
          <Route
            path="billing/balance"
            element={
              allow(can('billing:view')) ? (
                <Navigate to="/billing/balance/buy" replace />
              ) : (
                <Navigate to={can('wallet:view') ? '/billing/credits/overview' : '/servers'} replace />
              )
            }
          />
          <Route
            path="billing/balance/:section"
            element={
              allow(can('billing:view')) ? (
                <Suspense fallback={<PageLoadingFallback />}>
                  <BillingPage />
                </Suspense>
              ) : (
                <Navigate to={can('wallet:view') ? '/billing/credits/overview' : '/servers'} replace />
              )
            }
          />
          <Route
            path="wallet"
            element={
              allow(can('wallet:view') || can('billing:view')) ? (
                <Navigate to={can('wallet:view') ? '/billing/credits/overview' : '/billing/balance/buy'} replace />
              ) : (
                <Navigate to="/servers" replace />
              )
            }
          />
          <Route
            path="billing/resources/store"
            element={
              allow(can('store:view')) ? (
                <Suspense fallback={<PageLoadingFallback />}>
                  <StorePage />
                </Suspense>
              ) : (
                <Navigate to="/servers" replace />
              )
            }
          />
          <Route path="store" element={<Navigate to="/billing/resources/store" replace />} />
          <Route
            path="billing/rewards"
            element={
              rewardsEnabled && allow(can('rewards:view')) ? (
                <Navigate to="/billing/rewards/daily" replace />
              ) : (
                <Navigate to="/servers" replace />
              )
            }
          />
          <Route
            path="billing/rewards/:section"
            element={
              rewardsEnabled && allow(can('rewards:view')) ? (
                <Suspense fallback={<PageLoadingFallback />}>
                  <RewardsPage />
                </Suspense>
              ) : (
                <Navigate to="/servers" replace />
              )
            }
          />
          <Route
            path="rewards"
            element={<Navigate to={rewardsEnabled ? '/billing/rewards/daily' : '/servers'} replace />}
          />
          <Route
            path="account"
            element={
              <Suspense fallback={<PageLoadingFallback />}>
                <AccountPage />
              </Suspense>
            }
          />
          <Route
            path="team/*"
            element={
              allow(can('team:members:view') || can('team:settings:view') || can('team:logs:view')) ? (
                <Suspense fallback={<PageLoadingFallback />}>
                  <TeamPage />
                </Suspense>
              ) : (
                <Navigate to="/servers" replace />
              )
            }
          />
        </Route>
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
