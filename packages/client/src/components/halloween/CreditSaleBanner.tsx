import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CREDIT_SALE } from '@heliactyl/types/halloween';
import { Pumpkin } from './Pumpkin';

interface Remaining {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  done: boolean;
}

function diff(target: number): Remaining {
  const ms = target - Date.now();
  if (ms <= 0) return { days: 0, hours: 0, minutes: 0, seconds: 0, done: true };
  const seconds = Math.floor(ms / 1000);
  return {
    days: Math.floor(seconds / 86400),
    hours: Math.floor((seconds % 86400) / 3600),
    minutes: Math.floor((seconds % 3600) / 60),
    seconds: seconds % 60,
    done: false,
  };
}

function pad(n: number) {
  return String(n).padStart(2, '0');
}

export function CreditSaleBanner({ compact = false }: { compact?: boolean }) {
  const target = useMemo(() => Date.parse(CREDIT_SALE.endsAt), []);
  const [remaining, setRemaining] = useState<Remaining>(() => diff(target));

  useEffect(() => {
    const id = setInterval(() => setRemaining(diff(target)), 1000);
    return () => clearInterval(id);
  }, [target]);

  if (remaining.done) return null;

  const countdown = (
    <span className="font-mono tabular-nums">
      {remaining.days > 0 && (
        <>
          {pad(remaining.days)}
          <span className="mx-0.5 text-brand/60">d</span>
        </>
      )}
      {pad(remaining.hours)}
      <span className="mx-0.5 text-brand/60">:</span>
      {pad(remaining.minutes)}
      <span className="mx-0.5 text-brand/60">:</span>
      {pad(remaining.seconds)}
    </span>
  );

  return (
    <div className="halloween-sale-banner flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-brand/25 bg-brand/5 px-3 py-2 text-sm text-brand">
      <span className="inline-flex items-center gap-1.5 font-semibold">
        <Pumpkin className="h-4 w-4" />
        {CREDIT_SALE.bonusPercent}% bonus credits
      </span>
      <span className="text-brand/80">Ends in {countdown}</span>
      {!compact && (
        <Link to="/billing/credits/buy" className="ml-auto font-semibold underline-offset-2 hover:underline">
          Buy credits
        </Link>
      )}
    </div>
  );
}
