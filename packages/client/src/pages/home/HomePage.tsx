import { Skeleton } from '@/components/ui/Skeleton';
import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/providers/AuthProvider';
import { useTenants } from '@/providers/TenantProvider';
import { useDataCache } from '@/providers/DataCacheProvider';
import { useRecentPages } from '@/hooks/useRecentPages';
import { useApi } from '@/api/client';
import { useProduct } from '@/providers/AppProvider';
import { PlusUpgrade } from '@/components/PlusUpgrade';
import { markPlusIntroSeen, plusIntroSeen } from '@/utils/plusIntro';
import HomeSearch from './HomeSearch';
import { HomeColumn, ServerListRow, RecentListRow } from './ShortcutColumn';

const GREETINGS: Array<(name: string) => string> = [
  (name) => `Welcome back, ${name}`,
  (name) => `Hello again, ${name}`,
  (name) => `What's next, ${name}?`,
  (name) => `Good to see you, ${name}`,
  (name) => `Hey ${name}, let's get going`,
];

function pickGreeting(name: string): string {
  return GREETINGS[Math.floor(Math.random() * GREETINGS.length)](name);
}

export function HomePage() {
  const { user, token } = useAuth();
  const { selectedTenantId } = useTenants();
  const api = useApi(useCallback(() => token, [token]));
  const { cache } = useDataCache();
  const { recent } = useRecentPages();
  const product = useProduct();
  const consumerUpsell = product.profile === 'heliactyl';

  const servers = selectedTenantId ? cache.servers[selectedTenantId] || [] : [];
  const firstName = user?.username?.split(' ')[0] || 'there';

  const [greeting, setGreeting] = useState('');
  const [reveal, setReveal] = useState(false);
  const [showPlusIntro, setShowPlusIntro] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => {
      setGreeting(pickGreeting(firstName));
      setReveal(true);
    }, 300);
    return () => clearTimeout(t);
  }, [firstName]);

  useEffect(() => {
    if (!consumerUpsell || !selectedTenantId || plusIntroSeen()) return;
    let active = true;
    void (async () => {
      try {
        const plan = await api.billing.entitlements(selectedTenantId);
        if (!active || plan.plus) return;
        markPlusIntroSeen();
        setShowPlusIntro(true);
      } catch {}
    })();
    return () => {
      active = false;
    };
  }, [api, selectedTenantId, consumerUpsell]);

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col items-center gap-8 px-4 py-10 sm:px-8">
      <div className="flex h-9 flex-col items-center justify-center text-center">
        {reveal ? (
          <h1 className="text-3xl font-semibold tracking-tight text-neutral-900 dark:text-neutral-100">{greeting}</h1>
        ) : (
          <Skeleton className="h-9 w-72" />
        )}
      </div>

      <HomeSearch />

      <section className="grid w-full grid-cols-1 gap-x-6 gap-y-2 md:grid-cols-2">
        <HomeColumn
          title="Servers"
          count={servers.length}
          href="/servers"
          empty={
            <>
              You have no servers yet.{' '}
              <Link to="/servers" className="font-medium text-orange-600 hover:underline dark:text-orange-400">
                Create your first server
              </Link>
              .
            </>
          }
        >
          {servers.slice(0, 8).map((server) => (
            <ServerListRow key={server.id} server={server} />
          ))}
        </HomeColumn>

        <HomeColumn
          title="Recents"
          count={recent.length}
          href="/servers"
          empty={<>Pages you visit will show up here for quick access.</>}
        >
          {recent.slice(0, 8).map((page) => (
            <RecentListRow key={page.path} page={page} />
          ))}
        </HomeColumn>
      </section>

      {consumerUpsell && <PlusUpgrade open={showPlusIntro} onClose={() => setShowPlusIntro(false)} />}
    </div>
  );
}

export default HomePage;
