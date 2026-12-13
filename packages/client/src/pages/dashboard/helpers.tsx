export const formatRelativeTime = (dateInput: string | number | Date | null | undefined) => {
  if (!dateInput) return 'just now';
  const now = Date.now();
  const then = new Date(dateInput).getTime();
  const diff = Math.max(0, now - then);
  const s = Math.floor(diff / 1000);
  if (s < 45) return 'just now';
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d < 7) return `${d}d ago`;
  const w = Math.floor(d / 7);
  if (w < 5) return `${w}w ago`;
  const mo = Math.floor(d / 30);
  if (mo < 12) return `${mo}mo ago`;
  return `${Math.floor(d / 365)}y ago`;
};

export const bytesToGiB = (bytes: number) => (bytes > 0 ? bytes / (1024 * 1024 * 1024) : 0);
export const formatToTwo = (n: number) => (Math.round(n * 100) / 100).toFixed(2);

export const renderStatusDot = (statusRaw: string | undefined) => {
  const status = (statusRaw || 'unknown').toLowerCase();
  let color = 'bg-gray-400';
  if (status === 'running') color = 'bg-emerald-500';
  else if (status === 'starting' || status === 'stopping') color = 'bg-yellow-500';
  return (
    <span className="relative inline-flex h-3 w-3 items-center justify-center">
      <span className={`absolute h-3 w-3 rounded-full ${color} opacity-35`} />
      <span className={`relative h-1.5 w-1.5 rounded-full ${color}`} />
    </span>
  );
};
