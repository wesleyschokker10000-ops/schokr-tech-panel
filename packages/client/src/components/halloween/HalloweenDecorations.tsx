import { useHalloween } from '@/providers/HalloweenProvider';
function Cobweb({ className }: { className: string }) {
  return (
    <svg viewBox="0 0 120 120" fill="none" className={className} aria-hidden="true">
      <g stroke="currentColor" strokeWidth=".65">
        <path d="M0 0v112M0 0l31 108M0 0l65 89M0 0l90 65M0 0l109 30M0 0h116" />
        {[24, 48, 76, 108].map((r) => (
          <path
            key={r}
            d={`M0 ${r}Q${r * 0.14} ${r * 0.82} ${r * 0.28} ${r * 0.96}Q${r * 0.34} ${r * 0.7} ${r * 0.59} ${r * 0.81}Q${r * 0.57} ${r * 0.57} ${r * 0.82} ${r * 0.59}Q${r * 0.7} ${r * 0.34} ${r * 0.96} ${r * 0.28}Q${r * 0.82} ${r * 0.14} ${r} 0`}
          />
        ))}
      </g>
    </svg>
  );
}
export function HalloweenDecorations() {
  const { status, disabled } = useHalloween();
  if (!status?.active || disabled) return null;
  return (
    <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden" aria-hidden="true">
      <Cobweb className="absolute left-0 top-28 h-24 w-24 text-neutral-500/15 dark:text-neutral-300/10" />
      <Cobweb className="absolute right-0 top-28 h-20 w-20 -scale-x-100 text-neutral-500/15 dark:text-neutral-300/10" />
      <Cobweb className="absolute bottom-1 right-0 h-16 w-16 rotate-180 text-neutral-500/10 dark:text-neutral-300/10" />
    </div>
  );
}
