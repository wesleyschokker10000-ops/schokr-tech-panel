import { useBonusRitual } from '@/components/halloween/useBonusRitual';
import { HiddenPumpkin } from '@/components/halloween/HiddenPumpkin';
import { useLocale } from '@/hooks/useLocale';
import React, { useMemo, useState } from 'react';
import { ChevronLeftIcon, ChevronRightIcon } from '@heroicons/react/24/outline';
import { Card } from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import { PlaceholderPattern } from '@/components/ui/PlaceholderPattern';
import { cn } from '@/utils/cn';
import { formatCredits } from '@/utils/format';
import type { RewardsStatus } from '@/api/types';

function pad(value: number) {
  return String(value).padStart(2, '0');
}

function keyOf(date: Date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

interface DailyRewardsCalendarProps {
  daily: NonNullable<RewardsStatus['daily']>;
  claiming: boolean;
  onClaim: () => void;
  isOwner: boolean;
}

export function DailyRewardsCalendar({ daily, claiming, onClaim, isOwner }: DailyRewardsCalendarProps) {
  const ritual = useBonusRitual('bonus-almanac');
  const locale = useLocale();
  const weekdays = Array.from({ length: 7 }, (_, day) =>
    new Date(2020, 0, 6 + day).toLocaleDateString(locale, { weekday: 'short' }),
  );
  const today = useMemo(() => new Date(), []);
  const todayKey = keyOf(today);
  const [view, setView] = useState(() => ({ year: today.getFullYear(), month: today.getMonth() }));

  const streakKeys = useMemo(() => {
    const keys = new Set<string>();
    const count = Math.max(0, daily.currentStreak);
    const end = new Date();
    end.setHours(0, 0, 0, 0);
    // If not claimable, today is already part of the streak; otherwise the streak ends yesterday.
    if (daily.canClaim) end.setDate(end.getDate() - 1);
    const cursor = new Date(end);
    for (let i = 0; i < count; i++) {
      keys.add(keyOf(cursor));
      cursor.setDate(cursor.getDate() - 1);
    }
    return keys;
  }, [daily.canClaim, daily.currentStreak]);

  const { year, month } = view;
  const firstOfMonth = new Date(year, month, 1);
  const mondayOffset = (firstOfMonth.getDay() + 6) % 7;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const isCurrentMonth = year === today.getFullYear() && month === today.getMonth();
  const monthLabel = firstOfMonth.toLocaleDateString(locale, { month: 'long', year: 'numeric' });

  const moveMonth = (delta: number) => {
    ritual(delta < 0 ? 'previous' : 'next');
    setView((current) => {
      const next = new Date(current.year, current.month + delta, 1);
      return { year: next.getFullYear(), month: next.getMonth() };
    });
  };

  const cells: React.ReactNode[] = [];
  for (let i = 0; i < mondayOffset; i++) cells.push(<div key={`blank-${i}`} />);
  for (let day = 1; day <= daysInMonth; day++) {
    const date = new Date(year, month, day);
    const key = keyOf(date);
    const isToday = key === todayKey;
    const inStreak = streakKeys.has(key);
    const isFuture = key > todayKey;
    cells.push(
      <div
        key={key}
        title={date.toLocaleDateString(locale, { weekday: 'long', month: 'long', day: 'numeric' })}
        className={cn(
          'relative flex aspect-square items-center justify-center overflow-hidden rounded-lg border text-xs font-medium transition-colors',
          isToday
            ? 'border-neutral-900 bg-neutral-900 text-white dark:border-neutral-100 dark:bg-neutral-100 dark:text-neutral-900'
            : inStreak
              ? 'border-neutral-300 bg-neutral-100 text-neutral-900 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100'
              : isFuture
                ? 'border-transparent text-neutral-300 dark:text-neutral-700'
                : 'border-neutral-200 text-neutral-600 hover:border-neutral-300 dark:border-neutral-800 dark:text-neutral-400 dark:hover:border-neutral-700',
        )}
      >
        {inStreak && !isToday && (
          <PlaceholderPattern
            className="pointer-events-none absolute inset-0 h-full w-full stroke-neutral-300 dark:stroke-neutral-700"
            patternSize={6}
          />
        )}
        <span className="relative z-10">{day}</span>
        {isToday && (
          <span className="absolute bottom-1 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full bg-white/80 dark:bg-neutral-900/80" />
        )}
      </div>,
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
      {/* Calendar */}
      <div className="lg:col-span-2">
        <Card className="border-none">
          <div className="overflow-hidden rounded-lg border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900/40">
            <div className="flex items-center justify-between px-5 pt-5 pb-2">
              <div>
                <div className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                  Daily rewards calendar
                </div>
                <div className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">{monthLabel}</div>
                {!isCurrentMonth && <HiddenPumpkin id="spectre" className="-ml-2" />}
              </div>
              <div className="flex items-center gap-1">
                {!isCurrentMonth && (
                  <button
                    type="button"
                    onClick={() => {
                      setView({ year: today.getFullYear(), month: today.getMonth() });
                      ritual('today');
                    }}
                    className="mr-1 rounded-md px-2 py-1 text-xs font-medium text-neutral-500 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
                  >
                    Today
                  </button>
                )}
                <button
                  type="button"
                  aria-label="Previous month"
                  onClick={() => moveMonth(-1)}
                  className="flex h-7 w-7 items-center justify-center rounded-md text-neutral-500 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
                >
                  <ChevronLeftIcon className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  aria-label="Next month"
                  onClick={() => moveMonth(1)}
                  className="flex h-7 w-7 items-center justify-center rounded-md text-neutral-500 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
                >
                  <ChevronRightIcon className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-7 gap-1 px-4 mt-2">
              {weekdays.map((name) => (
                <div
                  key={name}
                  className="text-center text-[11px] font-medium tracking-tight text-neutral-400 dark:text-neutral-500"
                >
                  {name}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-1 px-4 py-3">{cells}</div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 pb-4 text-[11px] text-neutral-500 dark:text-neutral-400">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-neutral-900 dark:bg-neutral-100" />
                Today
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded border border-neutral-300 bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-800" />
                Streak day
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded border border-neutral-200 dark:border-neutral-800" />
                Available
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded border border-transparent bg-neutral-100 dark:bg-neutral-900" />
                Future
              </span>
            </div>
          </div>
        </Card>
        <HiddenPumpkin id="bonus-almanac" className="ml-auto mt-2 flex" />
      </div>

      {/* Claim + how it works */}
      <div className="space-y-4">
        <Card className="border-none">
          <div className="rounded-lg border border-neutral-200 p-5 bg-white dark:border-neutral-800 dark:bg-neutral-900/40">
            <div className="text-xs text-neutral-500 dark:text-neutral-400">Available now</div>
            <div className="mt-1 text-3xl font-semibold text-neutral-900 dark:text-neutral-100">
              {formatCredits(daily.totalRewardCents)} cr
            </div>

            <Button
              className="mt-4 w-full"
              size="md"
              disabled={!daily.canClaim || !isOwner || claiming}
              isLoading={claiming}
              onClick={onClaim}
            >
              {!isOwner ? 'Owner can claim' : daily.canClaim ? 'Claim daily reward' : 'Claimed today'}
            </Button>

            {!isOwner ? (
              <p className="mt-3 text-xs text-neutral-500 dark:text-neutral-400">
                Only the team owner can claim this daily reward.
              </p>
            ) : daily.canClaim ? (
              <p className="mt-3 text-xs text-neutral-500 dark:text-neutral-400">
                You can claim on one team you own per day.
              </p>
            ) : (
              <p className="mt-3 text-xs text-neutral-500 dark:text-neutral-400">Come back tomorrow to claim again.</p>
            )}
          </div>
        </Card>

        <Card className="border-none">
          <div className="rounded-lg border border-neutral-200 p-5 bg-white dark:border-neutral-800 dark:bg-neutral-900/40">
            <div className="flex items-center justify-between mb-3">
              <div className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">Streak</div>
              <div className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                {daily.currentStreak} {daily.currentStreak === 1 ? 'day' : 'days'}
              </div>
            </div>
            <div className="h-2 bg-neutral-200 dark:bg-neutral-800 rounded-full overflow-hidden">
              <div
                className="h-full bg-neutral-900 dark:bg-neutral-100 transition-all duration-500 rounded-full"
                style={{ width: `${Math.min(daily.currentStreak * 10, 100)}%` }}
              />
            </div>
            <div className="mt-4 grid grid-cols-2 gap-3 text-xs">
              <div className="rounded-lg border border-neutral-200 p-3 bg-neutral-50/60 dark:border-neutral-800 dark:bg-neutral-900">
                <div className="text-neutral-500 dark:text-neutral-400">Base reward</div>
                <div className="mt-1 font-semibold text-neutral-900 dark:text-neutral-100">
                  {formatCredits(daily.baseRewardCents)} cr
                </div>
              </div>
              <div className="rounded-lg border border-neutral-200 p-3 bg-neutral-50/60 dark:border-neutral-800 dark:bg-neutral-900">
                <div className="text-neutral-500 dark:text-neutral-400">Streak bonus</div>
                <div className="mt-1 font-semibold text-neutral-900 dark:text-neutral-100">
                  +{formatCredits(daily.streakBonusCents)} cr
                </div>
              </div>
            </div>
          </div>
        </Card>

        <Card className="border-none">
          <div className="rounded-lg border border-neutral-200 p-5 bg-white dark:border-neutral-800 dark:bg-neutral-900/40">
            <div className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">How it works</div>
            <ul className="mt-2 space-y-1 text-xs text-neutral-600 dark:text-neutral-400">
              <li>Claim once every day on a team you own.</li>
              <li>Keep your streak alive for bonus credits.</li>
              <li>Bonus grows by 5 credits per day, up to 50 credits.</li>
            </ul>
          </div>
        </Card>
      </div>
    </div>
  );
}

export default DailyRewardsCalendar;
