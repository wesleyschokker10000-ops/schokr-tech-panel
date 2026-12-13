import { HalloweenRounds } from '@/components/halloween/HalloweenRounds';
import { BONUS_PUMPKINS } from '@heliactyl/types/halloween';
import { useBonusRitual } from '@/components/halloween/useBonusRitual';
import { HiddenPumpkin } from '@/components/halloween/HiddenPumpkin';
import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useHalloween } from '@/providers/HalloweenProvider';
import { useAuth } from '@/providers/AuthProvider';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/Card';
import { Switch } from '@/components/ui/Switch';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { LoadingCards } from '@/components/ui/Skeleton';
import { EmptyState } from '@/components/ui/EmptyState';
import { Pumpkin } from '@/components/halloween/Pumpkin';
import { cn } from '@/utils/cn';

export default function HalloweenPage() {
  const ritual = useBonusRitual('bonus-constellation');
  const { status, error, disabled, setDisabled, refresh } = useHalloween();
  const { user } = useAuth();
  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => {
      if (!document.hidden) void refresh();
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [refresh]);
  if (!status && !error) return <LoadingCards count={3} />;
  if (!status)
    return (
      <Card className="p-5">
        <p role="alert">{error}</p>
        <Button className="mt-3" onClick={() => void refresh()}>
          Try again
        </Button>
      </Card>
    );
  const count = status.found.length;
  const awardedCents = status.awardedCents ?? status.rewardCents + status.bonusCents;
  return (
    <div className="space-y-6">
      <header>
        <div className="mb-3 flex items-center gap-2 text-sm text-brand">
          <Pumpkin className="size-5" />
          <span>24 October – 1 November 2026</span>
        </div>
        <h1 className="text-2xl font-semibold tracking-tight text-neutral-950 dark:text-white">Halloween Event 2026</h1>
        <p className="mt-2 max-w-2xl text-sm text-neutral-500 dark:text-neutral-400">
          Twenty little pumpkins have found their way into the console. Look around, collect them all, and take home 500
          credits.
        </p>
      </header>

      <Card className="overflow-hidden">
        <CardHeader>
          <div className="flex items-start justify-between gap-4">
            <div>
              <CardTitle>{status.completedAt ? 'A complete collection' : 'Your pumpkin collection'}</CardTitle>
              <CardDescription>
                {status.completedAt
                  ? `${status.rank ? `Finished #${status.rank}.` : 'Marked complete by staff.'} ${awardedCents ? `${(awardedCents / 100).toLocaleString()} credits were awarded to ${status.rewardTenantName ?? 'your personal team'}.` : 'No credits were awarded.'}`
                  : status.active
                    ? 'Click the tiny carved pumpkins hidden around the pages you use every day.'
                    : 'The hunt has ended. Your collection is saved.'}
              </CardDescription>
            </div>
            <span className="shrink-0 font-mono text-2xl tracking-tight tabular-nums text-neutral-950 dark:text-white">
              {count}
              <span className="text-base text-neutral-400"> / 20</span>
            </span>
          </div>
        </CardHeader>
        <CardContent>
          <div
            role="progressbar"
            aria-label="Pumpkins collected"
            aria-valuemin={0}
            aria-valuemax={20}
            aria-valuenow={count}
            className="mb-5 h-1.5 overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-800"
          >
            <div
              className="h-full rounded-full bg-brand transition-[width] duration-300 motion-reduce:transition-none"
              style={{ width: `${count * 5}%` }}
            />
          </div>
          <div className="grid grid-cols-5 gap-2 sm:grid-cols-10" aria-label="Pumpkin collection">
            {Array.from({ length: 20 }, (_, index) => (
              <button
                type="button"
                onClick={() => ritual(String(index + 1))}
                key={index}
                aria-label={index < count ? `Collected pumpkin ${index + 1}` : `Missing pumpkin ${index + 1}`}
                className={cn(
                  'flex aspect-square items-center justify-center rounded-lg border',
                  index < count
                    ? 'border-brand/20 bg-brand/5 text-brand'
                    : 'border-neutral-200 bg-neutral-50 text-neutral-300 dark:border-neutral-700/60 dark:bg-neutral-800/40 dark:text-neutral-600',
                )}
              >
                <Pumpkin className="size-6 sm:size-7" />
              </button>
            ))}
          </div>
          <HiddenPumpkin id="bonus-constellation" className="ml-auto mt-2 flex" />
          <p className="mt-4 text-xs text-neutral-500 dark:text-neutral-400">
            No purchase or running server needed. Progress is saved to your account. All rewards go to your oldest
            personal team.
          </p>
          {!user?.discordId && (
            <p className="mt-3 text-sm text-brand">
              <Link to="/account" className="underline underline-offset-4">
                Link your Discord account
              </Link>{' '}
              to start collecting. Join the Discord server before collecting your final pumpkin.
            </p>
          )}
          {disabled && status.active && (
            <p className="mt-3 text-sm text-neutral-500">
              Halloween visuals are hidden. Enable them below to continue collecting.
            </p>
          )}
        </CardContent>
      </Card>

      <HalloweenRounds />

      {status.bonus && (
        <Card>
          <CardHeader>
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="mb-2">
                  <Badge>Bonus round 1</Badge>
                </div>
                <CardTitle>After hours</CardTitle>
                <CardDescription>
                  Ten restless pumpkins only appear after the right sequence of actions. Find all ten for an extra{' '}
                  {status.bonus.rewardCents / 100} credits.
                </CardDescription>
              </div>
              <span className="shrink-0 font-mono text-2xl tabular-nums">
                {status.bonus.found.length}
                <span className="text-base text-neutral-400"> / 10</span>
              </span>
            </div>
          </CardHeader>
          <CardContent>
            <div
              role="progressbar"
              aria-label="Bonus pumpkins collected"
              aria-valuemin={0}
              aria-valuemax={10}
              aria-valuenow={status.bonus.found.length}
              className="mb-5 h-1.5 overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-800"
            >
              <div
                className="h-full rounded-full bg-brand transition-[width] duration-300 motion-reduce:transition-none"
                style={{ width: `${status.bonus.found.length * 10}%` }}
              />
            </div>
            {status.bonus.completedAt ? (
              <p className="mb-4 text-sm text-brand">
                Bonus hunt complete.{' '}
                {status.bonus.awardedCents === 0
                  ? 'Marked complete by staff without a credit reward.'
                  : `${(status.bonus.awardedCents ?? status.bonus.rewardCents) / 100} credits awarded to ${status.bonus.rewardTenantName ?? 'your personal team'}.`}
              </p>
            ) : (
              <p className="mb-4 text-xs text-neutral-500 dark:text-neutral-400">
                Independent of the original hunt and its leaderboard. Some riddles need a server you can manage. No
                purchases or running server required. Prepare forms without submitting them. Perform each ritual in
                order. A wrong turn or a pause over 15 minutes resets an unfinished ritual. Revealed pumpkins stay until
                collected.
              </p>
            )}
            <div className="divide-y divide-neutral-200 dark:divide-neutral-800">
              {BONUS_PUMPKINS.map((pumpkin, index) => (
                <details key={pumpkin.id} className="py-3 first:pt-0 last:pb-0">
                  <summary className="flex cursor-pointer list-none items-center gap-3 text-sm font-medium [&::-webkit-details-marker]:hidden">
                    <span className="font-mono text-xs text-neutral-400">{String(index + 1).padStart(2, '0')}</span>
                    <span className="flex-1">{pumpkin.name}</span>
                    <span
                      className={cn(
                        'text-xs',
                        status.bonus!.found.includes(pumpkin.id) ? 'text-brand' : 'text-neutral-500',
                      )}
                    >
                      {status.bonus!.found.includes(pumpkin.id)
                        ? 'Collected'
                        : status.bonus!.unlocked.includes(pumpkin.id)
                          ? 'Awakened'
                          : 'Read riddle'}
                    </span>
                  </summary>
                  <p className="mt-3 pl-7 text-sm leading-relaxed text-neutral-500 dark:text-neutral-400">
                    {pumpkin.clue}
                  </p>
                </details>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-4 sm:grid-cols-3">
        {status.bonusesCents.map((bonus, index) => (
          <Card key={bonus}>
            <CardContent className="pt-5">
              <p className="text-sm text-neutral-500 dark:text-neutral-400">
                {['First', 'Second', 'Third'][index]} to finish
              </p>
              <p className="mt-2 text-2xl font-semibold tracking-tight text-neutral-950 dark:text-white">
                +{bonus / 100}
                <span className="ml-1 text-sm font-normal text-neutral-500">bonus credits</span>
              </p>
              <p className="mt-2 text-xs text-neutral-500">{(status.rewardCents + bonus) / 100} credits in total</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>The first to find them all</CardTitle>
          <CardDescription>
            Ranked by completion time. The first three finishers receive their bonus automatically.
          </CardDescription>
        </CardHeader>
        <CardContent flush>
          {status.leaderboard.length ? (
            <div className="overflow-x-auto rounded-b-lg border border-neutral-200 dark:border-neutral-800">
              <table className="w-full text-left text-sm [&_th]:px-4 [&_td]:px-4">
                <thead>
                  <tr className="border-b border-neutral-200 text-xs text-neutral-500 dark:border-neutral-700">
                    <th className="pb-3 font-medium">Place</th>
                    <th className="pb-3 font-medium">Collector</th>
                    <th className="pb-3 font-medium">Completed</th>
                    <th className="pb-3 text-right font-medium">Reward</th>
                  </tr>
                </thead>
                <tbody>
                  {status.leaderboard.map((entry) => (
                    <tr
                      key={entry.rank}
                      className="border-b border-neutral-100 last:border-0 dark:border-neutral-700/50"
                    >
                      <td className="py-3 font-mono tabular-nums text-neutral-500">#{entry.rank}</td>
                      <td className="py-3 font-medium text-neutral-900 dark:text-neutral-100">
                        {entry.username}
                        {entry.rank === status.rank && (
                          <span className="ml-2">
                            <Badge>You</Badge>
                          </span>
                        )}
                      </td>
                      <td className="whitespace-nowrap py-3 text-xs text-neutral-500">
                        {new Date(entry.completedAt).toLocaleString(undefined, {
                          month: 'short',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </td>
                      <td className="py-3 text-right font-mono tabular-nums">
                        {((status.rewardCents + entry.bonusCents) / 100).toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState
              icon={<Pumpkin className="size-6" />}
              title="The night is still young"
              description="Nobody has found all 20 yet. The first spot could be yours."
            />
          )}
        </CardContent>
      </Card>

      <Card>
        <CardContent className="flex items-center justify-between gap-5 pt-5">
          <div>
            <h2 className="text-sm font-medium text-neutral-950 dark:text-white">Halloween visuals</h2>
            <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
              Pumpkins, cobwebs, and any other elements.
            </p>
          </div>
          <div className="shrink-0">
            <Switch checked={!disabled} onChange={(on) => setDisabled(!on)} label="Enable Halloween visuals" />
          </div>
        </CardContent>
      </Card>
      <details className="text-xs text-neutral-500 dark:text-neutral-400">
        <summary className="cursor-pointer">Event rules</summary>
        <p className="text-xs text-neutral-500 dark:text-neutral-400">
          The hunt closes 2 November at 00:00 UTC. One completion reward per person and linked Discord identity.
          Automated collection and alternate-account reward farming are not allowed.
        </p>
        <HiddenPumpkin id="harvest" className="ml-auto mt-2 flex" />
      </details>
    </div>
  );
}
