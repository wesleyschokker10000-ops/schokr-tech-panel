export function formatCredits(cents: number, opts?: { suffix?: boolean }) {
  const sign = cents < 0 ? '-' : '';
  const str = (Math.abs(cents) / 100)
    .toFixed(2)
    .replace(/\.00$/, '')
    .replace(/(\.\d)0$/, '$1');
  return opts?.suffix ? `${sign}${str} credits` : `${sign}${str}`;
}

export function formatWholeCredits(cents: number) {
  return `${Math.floor((Number(cents) || 0) / 100)} credits`;
}
