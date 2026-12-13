import { MorphingPopover } from '@/components/ui/MorphingPopover';
import { CreditsMenu } from '@/components/navbar/CreditsMenu';
import { DropdownScrollArea } from '@/components/ui/DropdownScrollArea';
import React from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAdminAccess } from '@/providers/AdminProvider';
import { useAuth } from '@/providers/AuthProvider';
import { useTenants } from '@/providers/TenantProvider';
import { useApi } from '@/api/client';
import { cn } from '@/utils/cn';
import { Avatar } from '@/components/ui/Avatar';
import {
  UserIcon,
  ArrowRightOnRectangleIcon,
  HomeIcon,
  ServerStackIcon,
  WalletIcon,
  CreditCardIcon,
  BuildingOfficeIcon,
  LanguageIcon,
  ShieldCheckIcon,
} from '@heroicons/react/24/outline';
import { formatCredits } from '@/components/navbar/format';
import { NavBanner } from '@/components/navbar/NavBanner';
import { TenantSelector } from '@/components/navbar/TenantSelector';
import { ServerSelector } from '@/components/navbar/ServerSelector';
import { ThemeRow } from '@/components/navbar/ThemeRow';
import { useSSE } from '@/hooks/useSSE';
import { useHalloween } from '@/providers/HalloweenProvider';
import { Pumpkin } from '@/components/halloween/Pumpkin';
import { isFeatureVisible, useProduct } from '@/providers/AppProvider';

const SearchModal = React.lazy(() => import('@/components/SearchModal'));
const TenantCreateModal = React.lazy(() =>
  import('@/components/navbar/TenantCreateModal').then((m) => ({ default: m.TenantCreateModal })),
);

export default function Navbar() {
  const { token, user, logout } = useAuth();
  const product = useProduct();
  const branding = product.branding;
  const halloweenEnabled = isFeatureVisible(product, 'halloween');
  const { allowed: isAdmin } = useAdminAccess();
  const { selectedTenantId } = useTenants();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { status: halloweenStatus } = useHalloween();
  const halloweenActive = halloweenEnabled && halloweenStatus?.active === true;
  const isServerPage = pathname.startsWith('/server/');
  const isTeamPage = pathname === '/team' || pathname.startsWith('/team/');
  const isFinancePage = pathname === '/billing' || pathname.startsWith('/billing/');
  const isSidebarLayoutPage = isServerPage || isTeamPage || isFinancePage || pathname.startsWith('/admin');
  const getToken = React.useCallback(() => token, [token]);
  const api = useApi(getToken);
  const [balanceCents, setBalanceCents] = React.useState<number | null>(null);
  const [searchOpen, setSearchOpen] = React.useState(false);
  const [userMenuOpen, setUserMenuOpen] = React.useState(false);
  const [creditsOpen, setCreditsOpen] = React.useState(false);
  const [tenantCreateOpen, setTenantCreateOpen] = React.useState(false);
  const headerRef = React.useRef<HTMLElement>(null);
  React.useLayoutEffect(() => {
    const header = headerRef.current;
    if (!header) return;
    const measure = () =>
      document.documentElement.style.setProperty('--app-navbar-height', `${header.getBoundingClientRect().height}px`);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(header);
    return () => {
      observer.disconnect();
      document.documentElement.style.removeProperty('--app-navbar-height');
    };
  }, []);
  const userMenuRef = React.useRef<HTMLDivElement>(null);
  const creditsMenuRef = React.useRef<HTMLDivElement>(null);
  const linkRefs = React.useRef(new Map<string, HTMLAnchorElement>());
  const innerSpanRefs = React.useRef(new Map<string, HTMLSpanElement>());
  const [indicator, setIndicator] = React.useState({ left: 0, width: 0, top: 0, height: 0, visible: false });
  const [hoveredNavKey, setHoveredNavKey] = React.useState<string | null>(null);

  const selectedTenantIdRef = React.useRef(selectedTenantId);
  const balanceRequest = React.useRef(0);
  React.useEffect(() => {
    selectedTenantIdRef.current = selectedTenantId;
  }, [selectedTenantId]);

  const loadBalance = React.useCallback(async () => {
    const request = ++balanceRequest.current;
    const tid = selectedTenantId;
    if (!tid) {
      setBalanceCents(null);
      return;
    }
    try {
      const r = await api.wallet.get(tid);
      if (selectedTenantIdRef.current !== tid || request !== balanceRequest.current) return;
      setBalanceCents(r.balanceCents ?? 0);
    } catch {
      if (selectedTenantIdRef.current !== tid || request !== balanceRequest.current) return;
      setBalanceCents(null);
    }
  }, [api, selectedTenantId]);

  const { isConnected: balanceStreamConnected } = useSSE({
    tenantIds: token && selectedTenantId ? [selectedTenantId] : [],
    onUpdate: (update) => {
      if (update.type === 'credits_updated' && update.tenantId === selectedTenantId) {
        balanceRequest.current++;
        setBalanceCents(update.data.balanceCents);
      }
    },
  });
  React.useEffect(() => {
    void loadBalance();
  }, [loadBalance, balanceStreamConnected]);

  React.useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === 'visible') void loadBalance();
    };
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [loadBalance]);

  React.useEffect(() => {
    setUserMenuOpen(false);
    setCreditsOpen(false);
    setSearchOpen(false);
  }, [pathname]);

  // Global ⌘K / / search shortcut
  React.useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const editable = (e.target as HTMLElement)?.closest('input, textarea, select, [contenteditable="true"]');
      if (pathname === '/') return; // home has its own inline search
      if ((e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey)) || (e.key === '/' && !editable)) {
        e.preventDefault();
        setSearchOpen(true);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pathname]);

  // Close user menu on outside click
  React.useEffect(() => {
    function onDocClick(e: MouseEvent) {
      const target = e.target as Node;
      if (userMenuOpen && userMenuRef.current && !userMenuRef.current.contains(target)) {
        setUserMenuOpen(false);
      }
      if (creditsOpen && creditsMenuRef.current && !creditsMenuRef.current.contains(target)) {
        setCreditsOpen(false);
      }
    }
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [userMenuOpen, creditsOpen]);

  const navLinks = [
    {
      label: 'Home',
      to: '/',
      exact: true,
      startsWith: ['/home'],
      icon: <HomeIcon strokeWidth={2} className="h-4 w-4" />,
    },
    {
      label: 'Servers',
      to: '/servers',
      exact: true,
      startsWith: ['/server/'],
      icon: <ServerStackIcon strokeWidth={2} className="h-4 w-4" />,
    },
    {
      label: 'Wallet',
      to: '/billing/credits/overview',
      startsWith: ['/billing/credits', '/billing/rewards', '/billing/resources', '/wallet', '/store', '/rewards'],
      icon: <WalletIcon strokeWidth={2} className="h-4 w-4" />,
    },
    {
      label: 'Billing',
      to: '/billing/plan',
      startsWith: ['/billing/plan', '/billing/balance', '/billing/invoices'],
      icon: <CreditCardIcon strokeWidth={2} className="h-4 w-4" />,
    },
    { label: 'Team', to: '/team', icon: <BuildingOfficeIcon strokeWidth={2} className="h-4 w-4" /> },
    ...(isAdmin
      ? [{ label: 'Admin', to: '/admin', icon: <ShieldCheckIcon strokeWidth={2} className="h-4 w-4" /> }]
      : []),
    ...(halloweenActive
      ? [{ label: 'Halloween 2026', to: '/halloween', icon: <Pumpkin className="h-4 w-4" />, alignEnd: true }]
      : []),
  ];

  const isActive = (link: { to: string; exact?: boolean; startsWith?: string[] }) => {
    if (link.startsWith?.some((p) => pathname.startsWith(p))) return true;
    if (link.exact) return pathname === link.to;
    return pathname.startsWith(link.to);
  };

  // Sliding tab indicator — measure active link position and slide a single element.
  // Uses offsetLeft/offsetWidth instead of getBoundingClientRect so that in-progress
  // CSS transitions on the container (max-width, padding) don't skew the measurement.
  React.useLayoutEffect(() => {
    function update() {
      const activeLink = navLinks.find((link) => link.to === hoveredNavKey) ?? navLinks.find((link) => isActive(link));
      if (!activeLink) {
        setIndicator((s) => (s.visible ? { ...s, visible: false } : s));
        return;
      }
      const el = linkRefs.current.get(activeLink.to);
      if (!el) {
        setIndicator((s) => (s.visible ? { ...s, visible: false } : s));
        return;
      }
      const inner = innerSpanRefs.current.get(activeLink.to);
      if (!inner) return;
      setIndicator({
        left: el.offsetLeft + inner.offsetLeft,
        width: inner.offsetWidth,
        top: el.offsetTop + inner.offsetTop,
        height: inner.offsetHeight,
        visible: true,
      });
    }
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, [pathname, hoveredNavKey, isAdmin]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <header
        ref={headerRef}
        className="sticky top-1 z-50 mx-1 mb-1 w-[calc(100%-0.5rem)] rounded bg-gray-100/90 dark:bg-neutral-900/90 backdrop-blur-lg border border-neutral-200 dark:border-neutral-800"
      >
        {/* ── Row 1: identity + actions ── */}
        <div>
          <div
            className="flex items-center h-12 sm:h-14 gap-1.5 sm:gap-3 navbar-identity"
            style={
              {
                maxWidth: isSidebarLayoutPage ? '100%' : '80rem',
                margin: '0 auto',
                '--nav-padding': isSidebarLayoutPage ? '0.75rem' : '2rem',
                transition:
                  'max-width 380ms cubic-bezier(0.16, 1, 0.3, 1), padding 380ms cubic-bezier(0.16, 1, 0.3, 1)',
              } as React.CSSProperties
            }
          >
            {/* Logo */}
            <Link to="/" className="logo-shimmer shrink-0" aria-label={branding.name}>
              {branding.logoUrl ? (
                <img src={branding.logoUrl} alt={branding.name} className="h-5 w-auto" />
              ) : (
                <span className="text-sm font-semibold tracking-tight text-neutral-900 dark:text-neutral-100">
                  {branding.name}
                </span>
              )}
            </Link>

            <span className="text-neutral-300 sm:ml-3 text-lg dark:text-neutral-700 select-none shrink-0">/</span>

            {/* Team selector */}
            <TenantSelector onCreateNew={() => setTenantCreateOpen(true)} />

            {/* Server selector — only on server pages, after another slash */}
            {isServerPage && (
              <div className="hidden sm:contents">
                <span className="text-neutral-300 text-lg dark:text-neutral-700 select-none shrink-0">/</span>
                <ServerSelector />
              </div>
            )}

            {/* Right side */}
            <div className="ml-auto flex items-center gap-2">
              {/* Live wallet balance and transfers */}
              <div className="relative" ref={creditsMenuRef}>
                <MorphingPopover
                  open={creditsOpen}
                  onClose={() => setCreditsOpen(false)}
                  label={
                    balanceCents == null ? (
                      '—'
                    ) : (
                      <>
                        {formatCredits(balanceCents).replace(' credits', '')}
                        <span className="credit-morph-suffix"> credits</span>
                      </>
                    )
                  }
                  trigger={
                    <button
                      type="button"
                      aria-label="Credits and transfers"
                      title={balanceCents == null ? 'Credits' : formatCredits(balanceCents)}
                      aria-expanded={creditsOpen}
                      onClick={() => {
                        setCreditsOpen((v) => !v);
                        setUserMenuOpen(false);
                      }}
                      className={cn(
                        'inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2 sm:px-3 py-1 font-medium transition-colors max-w-24 sm:max-w-none',
                        'bg-transparent text-gray-700 hover:text-gray-900',
                        'dark:text-neutral-300 dark:hover:text-neutral-100',
                      )}
                    >
                      <span
                        data-morph-source
                        className="invisible truncate text-xs sm:text-sm font-medium tabular-nums"
                        aria-live="polite"
                      >
                        {balanceCents == null ? (
                          '—'
                        ) : (
                          <>
                            <span className="sm:hidden">{formatCredits(balanceCents).replace(' credits', '')}</span>
                            <span className="hidden sm:inline">{formatCredits(balanceCents)}</span>
                          </>
                        )}
                      </span>
                    </button>
                  }
                >
                  <CreditsMenu
                    open={creditsOpen}
                    tenantId={selectedTenantId}
                    balanceCents={balanceCents}
                    onClose={() => setCreditsOpen(false)}
                    onBalance={setBalanceCents}
                  />
                </MorphingPopover>
              </div>

              {/* User avatar + menu */}
              <div className="relative" ref={userMenuRef}>
                <button
                  type="button"
                  onClick={() => setUserMenuOpen((v) => !v)}
                  className="flex items-center justify-center w-7 h-7 rounded-md overflow-hidden hover:ring-2 hover:ring-neutral-300 dark:hover:ring-neutral-600 transition-all cursor-pointer"
                  aria-label="Account menu"
                  aria-expanded={userMenuOpen}
                >
                  <Avatar
                    email={user?.email}
                    username={user?.username}
                    imageUrl={user?.avatarUrl || null}
                    size={28}
                    className="rounded-md"
                    fallbackClassName="bg-yellow-500"
                    fallbackTextClassName="text-yellow-900 text-[10px] font-bold"
                  />
                </button>

                {userMenuOpen && (
                  <div className="absolute right-0 top-full mt-2 w-56 rounded-md bg-white border border-black/10 dark:border-white/10 dark:bg-neutral-800 shadow-xl z-50 overflow-hidden animate-dropdown-in">
                    <DropdownScrollArea>
                      <div className="px-3 py-2.5 border-b border-neutral-100 dark:border-neutral-800">
                        <div data-no-i18n className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                          {user?.username}
                        </div>
                        <div className="text-[14px] text-neutral-500 dark:text-neutral-400 truncate">{user?.email}</div>
                      </div>
                      <div className="p-1 space-y-0.5">
                        <Link
                          to="/account"
                          onClick={() => setUserMenuOpen(false)}
                          className="flex items-center gap-2 w-full px-2.5 py-1.5 rounded-md text-xs text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-700"
                        >
                          <UserIcon className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate text-xs sm:text-sm font-medium tabular-nums">Account settings</span>
                        </Link>
                        <button
                          type="button"
                          onClick={() => {
                            setUserMenuOpen(false);
                            window.dispatchEvent(new CustomEvent('app:i18n-open'));
                          }}
                          className="flex cursor-pointer items-center gap-2 w-full px-2.5 py-1.5 rounded-md text-xs text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-700"
                        >
                          <LanguageIcon className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate text-xs sm:text-sm font-medium tabular-nums">Language</span>
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await logout();
                            setUserMenuOpen(false);
                            void navigate('/login', { replace: true });
                          }}
                          className="flex cursor-pointer items-center gap-2 w-full px-2.5 py-1.5 rounded-md text-xs text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30"
                        >
                          <ArrowRightOnRectangleIcon className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate text-xs sm:text-sm font-medium tabular-nums">Sign out</span>
                        </button>
                        <div className="border-t border-neutral-200 dark:border-neutral-700 !mt-1.5 !mb-1" />
                        <ThemeRow />
                      </div>
                    </DropdownScrollArea>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* ── Row 2: nav tabs ── */}
        <nav
          aria-label="Main navigation"
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) setHoveredNavKey(null);
          }}
          className="flex items-center h-11 sm:h-10 relative overflow-x-auto no-scrollbar"
          onMouseLeave={() => {
            setHoveredNavKey(null);
          }}
          style={{
            maxWidth: isSidebarLayoutPage ? '100%' : '80rem',
            margin: '0 auto',
            padding: isSidebarLayoutPage ? '0' : '0 1rem',
            transition: 'max-width 380ms cubic-bezier(0.16, 1, 0.3, 1)',
          }}
        >
          {/* Single sliding indicator */}
          <span
            data-active-nav="true"
            className="pointer-events-none absolute rounded-md border border-neutral-200 bg-neutral-100 shadow-sm dark:border-neutral-700 dark:bg-neutral-800 dark:shadow-none"
            style={{
              top: indicator.top,
              height: indicator.height,
              left: indicator.left,
              width: indicator.width,
              opacity: indicator.visible ? 1 : 0,
              transition: 'left 220ms cubic-bezier(0.16, 1, 0.3, 1), width 220ms cubic-bezier(0.16, 1, 0.3, 1)',
            }}
          />
          {navLinks.map((link) => {
            const active = isActive(link);
            const showBright = (active && !hoveredNavKey) || hoveredNavKey === link.to;
            const isHalloween = link.to === '/halloween';
            return (
              <Link
                key={link.to}
                ref={(el) => {
                  if (el) linkRefs.current.set(link.to, el);
                  else linkRefs.current.delete(link.to);
                }}
                to={link.to}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'relative inline-flex items-center h-full px-0.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0',
                  link.alignEnd && 'ml-auto',
                  showBright ? 'text-neutral-900 dark:text-neutral-100' : 'text-neutral-500 dark:text-neutral-400',
                )}
                onMouseEnter={() => setHoveredNavKey(link.to)}
                onFocus={() => setHoveredNavKey(link.to)}
              >
                <span
                  ref={(el) => {
                    if (el) innerSpanRefs.current.set(link.to, el);
                    else innerSpanRefs.current.delete(link.to);
                  }}
                  className="relative inline-flex items-center gap-1.5 rounded-md px-3 py-1.5"
                >
                  <span
                    className={cn(
                      'shrink-0 transition-colors',
                      isHalloween
                        ? 'text-brand'
                        : showBright
                          ? 'text-neutral-700 dark:text-neutral-300'
                          : 'text-neutral-400 dark:text-neutral-500',
                    )}
                  >
                    {link.icon}
                  </span>
                  {isHalloween ? <span className="halloween-nav-tab-shimmer">{link.label}</span> : link.label}
                </span>
              </Link>
            );
          })}
        </nav>
      </header>

      {pathname === '/servers' && product.profile === 'heliactyl' && <NavBanner />}

      {searchOpen && (
        <React.Suspense fallback={null}>
          <SearchModal open={searchOpen} onClose={() => setSearchOpen(false)} />
        </React.Suspense>
      )}
      {tenantCreateOpen && (
        <React.Suspense fallback={null}>
          <TenantCreateModal open={tenantCreateOpen} onClose={() => setTenantCreateOpen(false)} />
        </React.Suspense>
      )}
    </>
  );
}
