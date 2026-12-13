import { useEffect, useState } from 'react';

/** Keep exit frames mounted and cancel stale exits when an overlay reopens. */
export function useExitPresence(open: boolean, duration: number) {
  const [mounted, setMounted] = useState(open);
  useEffect(() => {
    if (open) {
      setMounted(true);
      return;
    }
    const timer = window.setTimeout(() => setMounted(false), duration);
    return () => window.clearTimeout(timer);
  }, [open, duration]);
  return open || mounted;
}
