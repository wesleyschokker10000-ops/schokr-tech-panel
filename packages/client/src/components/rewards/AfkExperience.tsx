import { HiddenPumpkin } from '@/components/halloween/HiddenPumpkin';
import React from 'react';
import { Link } from 'react-router-dom';
import { Card } from '@/components/ui/Card';
import { formatCredits } from '@/utils/format';

interface AfkStats {
  plusMultiplier?: number;
  activeCount: number;
  ratePerMinuteCents: number;
  partyMultiplier: number;
  estimatedPerMinuteCents: number;
}

interface AfkExperienceProps {
  stats: AfkStats | null;
  connected: boolean;
  verificationPending: boolean;
}

const PARTY_START = 3;
const PARTY_MAX = 13;

function formatDuration(seconds: number) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainingSeconds = seconds % 60;
  return hours > 0
    ? `${hours}h ${String(minutes).padStart(2, '0')}m`
    : `${minutes}m ${String(remainingSeconds).padStart(2, '0')}s`;
}

export function AfkExperience({ stats, connected, verificationPending }: AfkExperienceProps) {
  const [sessionStartedAt, setSessionStartedAt] = React.useState<number | null>(null);
  const [now, setNow] = React.useState(Date.now());

  React.useEffect(() => {
    if (!connected) {
      setSessionStartedAt(null);
      return;
    }
    const startedAt = Date.now();
    setSessionStartedAt(startedAt);
    setNow(startedAt);
    const interval = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(interval);
  }, [connected]);

  const activeCount = stats?.activeCount ?? 0;
  const multiplier = stats?.partyMultiplier ?? 1;
  const baseRate = stats?.ratePerMinuteCents ?? 35;
  const currentRate = stats?.estimatedPerMinuteCents ?? baseRate;
  const bonusRate = Math.max(0, currentRate - baseRate);
  const atMax = multiplier >= 2;
  const peopleNeeded = activeCount < PARTY_START ? PARTY_START - activeCount : 1;
  const nextMultiplier = activeCount < PARTY_START ? 1 : Math.min(2, multiplier + 0.1);
  const progress = Math.max(0, Math.min(100, ((activeCount - PARTY_START) / (PARTY_MAX - PARTY_START)) * 100));
  const sessionSeconds = connected && sessionStartedAt ? Math.max(0, Math.floor((now - sessionStartedAt) / 1000)) : 0;
  const status = connected ? 'Earning now' : verificationPending ? 'Verify to start' : 'Disconnected';

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
      <div className="space-y-4 xl:col-span-2">
        <Card className="overflow-hidden p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="text-sm font-semibold tracking-tight text-neutral-900 dark:text-neutral-100">
                Your AFK session
              </div>
              <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
                Keep this page open to earn credits automatically.
              </p>
            </div>
            <div
              role="status"
              className="inline-flex items-center gap-2 text-xs font-medium text-neutral-600 dark:text-neutral-300"
            >
              <span
                className={`size-1.5 rounded-full ${connected ? 'bg-neutral-900 dark:bg-neutral-100' : 'bg-neutral-400 dark:bg-neutral-600'}`}
              />
              {status}
            </div>
          </div>

          <div className="mt-8 flex flex-wrap items-end gap-x-3 gap-y-1">
            <span className="text-4xl font-semibold tracking-tight text-neutral-950 dark:text-white sm:text-5xl">
              {stats ? formatCredits(currentRate) : '—'}
            </span>
            <span className="pb-1 text-sm font-medium text-neutral-500 dark:text-neutral-400">credits / min</span>
          </div>
          <p className="mt-2 text-sm text-neutral-500 dark:text-neutral-400">
            {stats
              ? `About ${formatCredits(currentRate * 60)} credits per hour at the current rate.`
              : 'Waiting for live rate data.'}
          </p>

          {stats?.plusMultiplier === 1.3 && (
            <p className="mt-3 text-sm font-medium text-brand">Plus · 30% earning boost included</p>
          )}
          <div className="mt-6 grid grid-cols-1 gap-3 border-t border-neutral-200 pt-5 dark:border-neutral-700/70 sm:grid-cols-3">
            <div>
              <div className="text-xs font-medium text-neutral-500 dark:text-neutral-400">Base rate</div>
              <div className="mt-1 text-base font-semibold tracking-tight text-neutral-900 dark:text-neutral-100">
                {stats ? formatCredits(baseRate) : '—'}{' '}
                <span className="text-xs font-medium text-neutral-500">cr/min</span>
              </div>
            </div>
            <div>
              <div className="text-xs font-medium text-neutral-500 dark:text-neutral-400">Party bonus</div>
              <div className="mt-1 text-base font-semibold tracking-tight text-neutral-900 dark:text-neutral-100">
                {stats ? `+${formatCredits(bonusRate)}` : '—'}{' '}
                <span className="text-xs font-medium text-neutral-500">cr/min</span>
              </div>
            </div>
            <div>
              <div className="text-xs font-medium text-neutral-500 dark:text-neutral-400">Session time</div>
              <div className="mt-1 text-base font-semibold tabular-nums tracking-tight text-neutral-900 dark:text-neutral-100">
                {connected ? formatDuration(sessionSeconds) : '—'}
              </div>
            </div>
          </div>
        </Card>

        <Card className="p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="text-sm font-semibold tracking-tight text-neutral-900 dark:text-neutral-100">
                Party mode
              </div>
              <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
                Everyone AFK across the platform helps raise the reward rate.
              </p>
            </div>
            <div className="text-lg font-semibold tabular-nums tracking-tight text-neutral-900 dark:text-neutral-100">
              {stats ? `${multiplier.toFixed(2)}×` : '—'}
            </div>
          </div>

          <div className="mt-6 flex items-end justify-between gap-3">
            <div>
              <div className="text-3xl font-semibold tabular-nums tracking-tight text-neutral-900 dark:text-neutral-100">
                {stats ? activeCount : '—'}
              </div>
              <div className="text-xs font-medium text-neutral-500 dark:text-neutral-400">people active now</div>
            </div>
            <div className="max-w-[15rem] text-right text-xs font-medium text-neutral-600 dark:text-neutral-300">
              {!stats
                ? 'Waiting for live party data'
                : atMax
                  ? 'Maximum 2× boost unlocked'
                  : activeCount < PARTY_START
                    ? `${peopleNeeded} more ${peopleNeeded === 1 ? 'person' : 'people'} to start Party Mode`
                    : `${peopleNeeded} more person for ${nextMultiplier.toFixed(2)}×`}
            </div>
          </div>

          <div
            className="mt-4 h-2 overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-700/70"
            role="progressbar"
            aria-label="Party Mode boost progress"
            aria-valuemin={1}
            aria-valuemax={2}
            aria-valuenow={multiplier}
          >
            <div
              className="h-full rounded-full bg-neutral-900 transition-[width] duration-500 dark:bg-neutral-100"
              style={{ width: `${progress}%` }}
            />
          </div>
          <div className="mt-2 flex justify-between text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
            <span>3 people · 1×</span>
            <span>8 people · 1.5×</span>
            <span>13 people · 2×</span>
          </div>
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-neutral-200 pt-4 dark:border-neutral-700/70">
            <span className="text-xs text-neutral-500 dark:text-neutral-400">
              Each person after the first 3 adds 0.1×, up to 2×.
            </span>
            <Link
              to="/billing/rewards/referrals"
              className="text-sm font-medium text-neutral-900 underline-offset-4 hover:underline dark:text-neutral-100"
            >
              Invite friends
            </Link>
          </div>
        </Card>
      </div>

      <Card className="h-fit p-5 sm:p-6">
        <h3 className="text-sm font-semibold tracking-tight text-neutral-900 dark:text-neutral-100">
          How earning works
        </h3>
        <div className="mt-5 space-y-5">
          <div>
            <div className="text-sm font-medium text-neutral-900 dark:text-neutral-100">1. Stay on this page</div>
            <p className="mt-1 text-sm leading-6 text-neutral-500 dark:text-neutral-400">
              Your session starts automatically and stays active while this page remains open.
            </p>
          </div>
          <div>
            <div className="text-sm font-medium text-neutral-900 dark:text-neutral-100">2. Earn every minute</div>
            <p className="mt-1 text-sm leading-6 text-neutral-500 dark:text-neutral-400">
              The rate shown is an estimate per active user. Credits are added to your team periodically.
            </p>
          </div>
          <div>
            <div className="text-sm font-medium text-neutral-900 dark:text-neutral-100">3. Grow the party</div>
            <p className="mt-1 text-sm leading-6 text-neutral-500 dark:text-neutral-400">
              More active people across the platform increase everyone’s rate.
            </p>
          </div>
        </div>
      </Card>
      <HiddenPumpkin id="shadow" className="ml-auto mt-2 flex" />
    </div>
  );
}
