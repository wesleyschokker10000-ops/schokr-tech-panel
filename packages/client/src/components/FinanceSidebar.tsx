import { MobileSectionNav } from '@/components/layout/MobileSectionNav';
import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { cn } from '@/utils/cn';
import {
  BanknotesIcon,
  CalendarDaysIcon,
  ClockIcon,
  LockClosedIcon,
  MoonIcon,
  PlusCircleIcon,
  ShoppingBagIcon,
  Squares2X2Icon,
  TrophyIcon,
  UserGroupIcon,
  WalletIcon,
} from '@heroicons/react/24/outline';

export function FinanceSidebar() {
  const { pathname } = useLocation();
  const linkRefs = React.useRef(new Map<string, HTMLAnchorElement>());
  const [indicator, setIndicator] = React.useState({ top: 0, height: 0, visible: false });

  const walletItems = [
    { to: '/billing/credits/overview', label: 'Overview', icon: Squares2X2Icon },
    { to: '/billing/credits/pockets', label: 'Pockets', icon: WalletIcon },
    { to: '/billing/credits/savings', label: 'Savings', icon: BanknotesIcon },
    { to: '/billing/credits/staking', label: 'Staking', icon: LockClosedIcon },
  ];
  const billingMode = /^\/billing\/(?:balance|plan|invoices)(?:\/|$)/.test(pathname);
  const paymentItems = [
    { to: '/billing/plan', label: 'Plan & subscription', icon: Squares2X2Icon },
    { to: '/billing/invoices', label: 'Invoices', icon: BanknotesIcon },
  ];
  const balanceItems = [
    { to: '/billing/balance/buy', label: 'Buy credits', icon: PlusCircleIcon },
    { to: '/billing/balance/history', label: 'Purchase history', icon: ClockIcon },
  ];
  const rewardItems = [
    { to: '/billing/rewards/daily', label: 'Daily', icon: CalendarDaysIcon },
    { to: '/billing/rewards/afk', label: 'AFK', icon: MoonIcon },
    { to: '/billing/rewards/leaderboard', label: 'Leaderboard', icon: TrophyIcon },
    { to: '/billing/rewards/referrals', label: 'Referrals', icon: UserGroupIcon },
  ];
  const resourceItems = [{ to: '/billing/resources/store', label: 'Store', icon: ShoppingBagIcon }];
  const creditItems = billingMode ? paymentItems : walletItems;
  const visibleBalanceItems = billingMode ? balanceItems : [];
  const visibleRewardItems = billingMode ? [] : rewardItems;
  const visibleResourceItems = billingMode ? [] : resourceItems;
  const navItems = [...creditItems, ...visibleBalanceItems, ...visibleRewardItems, ...visibleResourceItems];

  const isItemActive = (item: (typeof navItems)[number]) => pathname === item.to;

  React.useLayoutEffect(() => {
    function update() {
      const activeItem = navItems.find((item) => isItemActive(item));
      if (!activeItem) {
        setIndicator((s) => (s.visible ? { ...s, visible: false } : s));
        return;
      }
      const el = linkRefs.current.get(activeItem.to);
      if (!el) {
        setIndicator((s) => (s.visible ? { ...s, visible: false } : s));
        return;
      }
      setIndicator((prev) => {
        const next = { top: el.offsetTop, height: el.offsetHeight, visible: true };
        if (prev.top === next.top && prev.height === next.height && prev.visible === next.visible) return prev;
        return next;
      });
    }
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, [pathname]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <aside
      className={cn(
        'app-sidebar bg-white dark:bg-neutral-950 z-30',
        'border-b border-neutral-200 dark:border-neutral-800',
        'md:w-52 md:shrink-0 md:border-b-0 md:overflow-y-auto md:self-start',
      )}
    >
      {/* Mobile: horizontal scrollable strip — all items in one row */}
      <MobileSectionNav
        label={billingMode ? 'Billing' : 'Wallet'}
        items={navItems.map((item) => ({ ...item, icon: <item.icon className="size-4" /> }))}
        active={navItems.find(isItemActive)?.to ?? ''}
      />

      {/* Desktop: vertical sidebar */}
      <div className="hidden md:block p-2">
        <nav className="space-y-0.5 relative">
          <div
            className="pointer-events-none absolute inset-x-0 rounded-md border border-neutral-200 bg-neutral-100 shadow-sm dark:border-neutral-700 dark:bg-neutral-800 dark:shadow-none"
            style={{
              top: indicator.top,
              height: indicator.height,
              opacity: indicator.visible ? 1 : 0,
              transition:
                'top 260ms cubic-bezier(0.16, 1, 0.3, 1), height 260ms cubic-bezier(0.16, 1, 0.3, 1), opacity 150ms ease',
            }}
          />
          <div className="px-2 pt-1 pb-1 text-[13px] font-semibold text-neutral-600 dark:text-neutral-500">
            {billingMode ? 'Billing' : 'Credits'}
          </div>
          {creditItems.map((item, index) => {
            const active = isItemActive(item);
            return (
              <Link
                key={item.to}
                ref={(el) => {
                  if (el) linkRefs.current.set(item.to, el);
                  else linkRefs.current.delete(item.to);
                }}
                to={item.to}
                style={{ animationDelay: `${index * 30}ms` }}
                className={cn(
                  'relative flex items-center gap-2.5 rounded-md px-2 py-1.5 text-sm cursor-pointer w-full',
                  active
                    ? 'font-medium text-neutral-900 dark:text-neutral-100'
                    : 'font-medium text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100',
                )}
              >
                <item.icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </Link>
            );
          })}
          {billingMode && (
            <div className="px-2 pt-4 pb-1 text-[13px] font-semibold text-neutral-600 dark:text-neutral-500">
              Payments
            </div>
          )}
          {visibleBalanceItems.map((item, index) => {
            const active = isItemActive(item);
            return (
              <Link
                key={item.to}
                ref={(el) => {
                  if (el) linkRefs.current.set(item.to, el);
                  else linkRefs.current.delete(item.to);
                }}
                to={item.to}
                style={{ animationDelay: `${(index + creditItems.length) * 30}ms` }}
                className={cn(
                  'relative flex items-center gap-2.5 rounded-md px-2 py-1.5 text-sm cursor-pointer w-full',
                  active
                    ? 'font-medium text-neutral-900 dark:text-neutral-100'
                    : 'font-medium text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100',
                )}
              >
                <item.icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </Link>
            );
          })}
          {!billingMode && (
            <div className="px-2 pt-4 pb-1 text-[13px] font-semibold text-neutral-600 dark:text-neutral-500">
              Rewards
            </div>
          )}
          {visibleRewardItems.map((item, index) => {
            const active = isItemActive(item);
            return (
              <Link
                key={item.to}
                ref={(el) => {
                  if (el) linkRefs.current.set(item.to, el);
                  else linkRefs.current.delete(item.to);
                }}
                to={item.to}
                style={{ animationDelay: `${(index + creditItems.length + balanceItems.length) * 30}ms` }}
                className={cn(
                  'relative flex items-center gap-2.5 rounded-md px-2 py-1.5 text-sm cursor-pointer w-full',
                  active
                    ? 'font-medium text-neutral-900 dark:text-neutral-100'
                    : 'font-medium text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100',
                )}
              >
                <item.icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </Link>
            );
          })}
          {!billingMode && (
            <div className="px-2 pt-4 pb-1 text-[13px] font-semibold text-neutral-600 dark:text-neutral-500">
              Resources
            </div>
          )}
          {visibleResourceItems.map((item, index) => {
            const active = isItemActive(item);
            return (
              <Link
                key={item.to}
                ref={(el) => {
                  if (el) linkRefs.current.set(item.to, el);
                  else linkRefs.current.delete(item.to);
                }}
                to={item.to}
                style={{
                  animationDelay: `${(index + creditItems.length + balanceItems.length + rewardItems.length) * 30}ms`,
                }}
                className={cn(
                  'relative flex items-center gap-2.5 rounded-md px-2 py-1.5 text-sm cursor-pointer w-full',
                  active
                    ? 'font-medium text-neutral-900 dark:text-neutral-100'
                    : 'font-medium text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100',
                )}
              >
                <item.icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>
      </div>
    </aside>
  );
}
