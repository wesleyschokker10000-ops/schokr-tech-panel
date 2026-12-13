export const permissionGroups: Array<{ title: string; items: Array<{ key: string; label: string }> }> = [
  {
    title: 'Dashboard',
    items: [
      { key: 'dashboard:view', label: 'View dashboard' },
      { key: 'dashboard:servers', label: 'View dashboard servers area' },
      { key: 'dashboard:activity', label: 'View dashboard activity area' },
    ],
  },
  {
    title: 'Team',
    items: [
      { key: 'team:members:view', label: 'View members' },
      { key: 'team:members:manage', label: 'Manage members' },
      { key: 'team:settings:view', label: 'View team settings' },
      { key: 'team:settings:manage', label: 'Manage team settings' },
      { key: 'team:logs:view', label: 'View team logs' },
      { key: 'team:roles:view', label: 'View roles' },
      { key: 'team:roles:manage', label: 'Manage roles' },
    ],
  },
  {
    title: 'Servers',
    items: [
      { key: 'servers:view', label: 'View servers list' },
      { key: 'servers:create', label: 'Create servers' },
      { key: 'servers:delete', label: 'Delete servers' },
      { key: 'servers:console', label: 'Access console' },
      { key: 'servers:power', label: 'Use power controls' },
      { key: 'servers:files', label: 'Access files' },
      { key: 'servers:backups', label: 'Access backups' },
      { key: 'servers:snapshots', label: 'Access snapshots' },
      { key: 'servers:schedules', label: 'Access schedules' },
      { key: 'servers:startup', label: 'Access startup' },
      { key: 'servers:network', label: 'Access network' },
      { key: 'servers:resources', label: 'Access resources' },
      { key: 'servers:settings', label: 'Access server settings' },
      { key: 'servers:activity', label: 'Access server activity' },
    ],
  },
  {
    title: 'Platform',
    items: [
      { key: 'billing:view', label: 'View billing' },
      { key: 'wallet:view', label: 'View wallet' },
      { key: 'wallet:transfer', label: 'Transfer team credits' },
      { key: 'wallet:manage', label: 'Manage wallet and pockets' },
      { key: 'store:purchase', label: 'Purchase resources' },
      { key: 'billing:manage', label: 'Manage credit purchases' },
      { key: 'store:view', label: 'View store' },
      { key: 'rewards:view', label: 'View rewards' },
    ],
  },
];
