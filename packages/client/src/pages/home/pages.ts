/**
 * Static registry of navigable pages used by home search and the recent-pages
 * tracker. Kept central so both features agree on labels and destinations.
 */
export interface PageEntry {
  label: string;
  description: string;
  to: string;
  keywords?: string[];
  /** Match on a prefix of the pathname (e.g. any server page). */
  prefix?: string;
}

export const PAGES: PageEntry[] = [
  { label: 'Home', description: 'Dashboard', to: '/', keywords: ['overview'] },
  { label: 'Servers', description: 'Hosting', to: '/servers', keywords: ['hosting', 'create'] },
  {
    label: 'Team',
    description: 'Members & access',
    to: '/team',
    keywords: ['members', 'roles', 'settings', 'activity'],
  },
  {
    label: 'Credits',
    description: 'Economy',
    to: '/billing/credits/overview',
    keywords: ['wallet', 'transfer', 'pockets', 'staking', 'savings'],
  },
  {
    label: 'Rewards',
    description: 'Economy',
    to: '/billing/rewards/daily',
    keywords: ['daily', 'afk', 'leaderboard', 'referrals'],
  },
  {
    label: 'Store',
    description: 'Upgrades',
    to: '/billing/resources/store',
    keywords: ['buy', 'upgrade', 'resources'],
  },
  {
    label: 'Account',
    description: 'Profile & settings',
    to: '/account',
    keywords: ['avatar', 'banner', 'username', 'bio'],
  },
];

/** Higher-granularity page entries that only appear when searching. */
export const SEARCH_PAGES: PageEntry[] = [
  ...PAGES,
  { label: 'Server console', description: 'Live terminal', to: '/server', keywords: ['console', 'terminal', 'log'] },
  { label: 'Files', description: 'Server file manager', to: '/server', keywords: ['file', 'editor', 'upload'] },
  { label: 'Backups', description: 'Server backups', to: '/server', keywords: ['backup', 'restore'] },
  { label: 'Databases', description: 'Server databases', to: '/server', keywords: ['database', 'sql', 'mysql'] },
  { label: 'Schedules', description: 'Automated tasks', to: '/server', keywords: ['cron', 'schedule', 'task'] },
  { label: 'Network', description: 'Allocations & ports', to: '/server', keywords: ['allocation', 'port', 'proxy'] },
  {
    label: 'Settings',
    description: 'Server settings',
    to: '/server',
    keywords: ['rename', 'transfer', 'sftp', 'danger'],
  },
];

export function labelForPath(pathname: string): string {
  if (pathname === '/' || pathname === '/home') return 'Home';
  if (pathname === '/servers') return 'Servers';
  if (pathname.startsWith('/server/')) {
    const rest = pathname.slice('/server/'.length);
    const sub = rest.split('/')[1];
    switch (sub) {
      case 'files':
        return 'Files';
      case 'backups':
        return 'Backups';
      case 'databases':
        return 'Databases';
      case 'schedules':
        return 'Schedules';
      case 'network':
        return 'Network';
      case 'settings':
        return 'Settings';
      case 'startup':
        return 'Startup';
      case 'resources':
        return 'Resources';
      case 'activity':
        return 'Activity';
      case 'snapshots':
        return 'Snapshots';
      default:
        return 'Console';
    }
  }
  if (pathname.startsWith('/team')) return 'Team';
  if (pathname.startsWith('/billing/credits')) return 'Credits';
  if (pathname.startsWith('/billing/rewards')) return 'Rewards';
  if (pathname.startsWith('/billing/resources')) return 'Store';
  if (pathname.startsWith('/billing/balance')) return 'Balance';
  if (pathname === '/account') return 'Account';
  return 'Home';
}
