export function formatTimestamp(timestamp: string | Date) {
  const date = typeof timestamp === 'string' ? new Date(timestamp) : timestamp;
  if (Number.isNaN(date.getTime())) return String(timestamp);
  const diffMs = Date.now() - date.getTime();
  const diffSeconds = Math.floor(diffMs / 1000);
  if (diffSeconds < 45) return 'just now';
  if (diffSeconds < 90) return '1 min ago';
  const diffMinutes = Math.floor(diffSeconds / 60);
  if (diffMinutes < 60) return `${diffMinutes} min${diffMinutes === 1 ? '' : 's'} ago`;
  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return `${diffHours} hour${diffHours === 1 ? '' : 's'} ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 7) return `${diffDays} day${diffDays === 1 ? '' : 's'} ago`;
  return date.toLocaleString();
}

const actionMap: Record<string, string> = {
  'auth:success': 'Signed in',
  'auth:fail': 'Sign-in failed',
  'auth:logout': 'Signed out',
  'auth:register': 'Account created',
  'account:update': 'Account updated',
  'session:revoke': 'Session revoked',
  'session:issue': 'Session issued',
};

export function formatActionLabel(action: string) {
  if (actionMap[action]) return actionMap[action];
  return action
    .replace(/[:]/g, ' · ')
    .replace(/[_-]/g, ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export function summarizeMetadata(metadata?: Record<string, unknown> | null) {
  if (!metadata) return null;
  const entries = Object.entries(metadata);
  if (!entries.length) return null;
  return entries
    .map(([key, value]) => `${key}: ${typeof value === 'object' ? JSON.stringify(value) : String(value)}`)
    .join(' · ');
}
