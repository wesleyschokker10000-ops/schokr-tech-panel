import { useState } from 'react';
import type { LeaderboardEntry } from '@/api/client';
import { Avatar } from '@/components/ui/Avatar';
import { Card } from '@/components/ui/Card';
import Tooltip from '@/components/ui/Tooltip';
import { cn } from '@/utils/cn';
import { formatCredits } from '@/utils/format';
import { ProfileModal } from './ProfileModal';
import { ProfilePeek } from './ProfilePeek';

function PersonAvatar({ entry, size }: { entry: LeaderboardEntry; size: number }) {
  return (
    <Avatar
      username={entry.username || entry.owner}
      imageUrl={entry.isPrivate ? null : entry.avatarUrl}
      size={size}
      className="!rounded-md"
    />
  );
}

function podiumClass(place: number) {
  if (place === 1) {
    return 'h-32 bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900 border-2 border-neutral-800 dark:border-neutral-200 shadow-lg';
  }
  if (place === 2) return 'h-24 bg-neutral-200 text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400';
  return 'h-20 bg-neutral-200 text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400';
}

export function LeaderboardBoard({ leaders }: { leaders: LeaderboardEntry[] }) {
  const [peek, setPeek] = useState<LeaderboardEntry | null>(null);
  const [peekOpen, setPeekOpen] = useState(false);
  const [modalTag, setModalTag] = useState<string | null>(null);

  function openPeek(entry: LeaderboardEntry) {
    if (!entry.tag && !entry.username) return;
    setPeek(entry);
    setPeekOpen(true);
  }

  function openProfile(entry: LeaderboardEntry) {
    const tag = entry.tag || entry.username;
    if (!tag) return;
    setPeekOpen(false);
    setModalTag(tag);
  }

  const podium = [
    leaders[1] ? { entry: leaders[1], place: 2, label: '2nd' } : null,
    leaders[0] ? { entry: leaders[0], place: 1, label: '1st' } : null,
    leaders[2] ? { entry: leaders[2], place: 3, label: '3rd' } : null,
  ].filter((item): item is { entry: LeaderboardEntry; place: number; label: string } => !!item);

  return (
    <div className="space-y-6">
      {podium.length > 0 && (
        <Card className="border-none">
          <div className="rounded-lg bg-white p-6 dark:bg-neutral-900/40">
            <div className="mb-4 flex items-end justify-center gap-4">
              {podium.map(({ entry, place, label }) => (
                <Tooltip key={entry.tenantId} content="Show profile" placement="top" delay={200}>
                  <button
                    type="button"
                    onClick={() => openPeek(entry)}
                    className="flex max-w-[140px] flex-1 cursor-pointer flex-col items-center text-left"
                  >
                    <div className="mb-3 w-full">
                      <div className="relative mx-auto mb-3 w-fit">
                        <PersonAvatar entry={entry} size={place === 1 ? 56 : 48} />
                        <span
                          className={cn(
                            'absolute -right-1 -bottom-1 grid h-5 w-5 place-items-center rounded-full text-[10px] font-bold ring-2 ring-white dark:ring-neutral-900',
                            place === 1
                              ? 'bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900'
                              : 'bg-neutral-200 text-neutral-700 dark:bg-neutral-700 dark:text-neutral-100',
                          )}
                        >
                          {place}
                        </span>
                      </div>
                      <div className="text-center">
                        <div className="truncate text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                          {entry.username || entry.owner}
                          {entry.discriminator && (
                            <span className="font-medium text-neutral-400">#{entry.discriminator}</span>
                          )}
                        </div>
                        <div className="truncate text-xs text-neutral-600 dark:text-neutral-400">
                          {entry.tenantName}
                        </div>
                        <div className="mt-1 text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                          {formatCredits(entry.creditsCents)} cr
                        </div>
                      </div>
                    </div>
                    <div
                      className={`flex w-full items-center justify-center rounded-t-xl rounded-b-md ${podiumClass(place)}`}
                    >
                      <span className="text-2xl font-bold">{label}</span>
                    </div>
                  </button>
                </Tooltip>
              ))}
            </div>
          </div>
        </Card>
      )}

      {leaders.length > 3 && (
        <div className="space-y-3">
          <div
            className="px-1 text-xs tracking-tight text-neutral-500 dark:text-neutral-400"
            style={{ fontFamily: 'IBM Plex Mono' }}
          >
            Other rankings
          </div>
          {leaders.slice(3).map((row, i) => (
            <Card key={row.tenantId} className="border-none">
              <Tooltip content="Show profile" placement="top" delay={200}>
                <button
                  type="button"
                  onClick={() => openPeek(row)}
                  className="flex w-full cursor-pointer items-center justify-between rounded-lg bg-white p-4 text-left dark:bg-neutral-900/40"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="relative shrink-0">
                      <PersonAvatar entry={row} size={36} />
                      <span className="absolute -right-1 -bottom-1 grid h-4 w-4 place-items-center rounded-full bg-neutral-200 text-[9px] font-bold text-neutral-700 ring-2 ring-white dark:bg-neutral-700 dark:text-neutral-100 dark:ring-neutral-900">
                        {i + 4}
                      </span>
                    </div>
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                        {row.username || row.owner}
                        {row.discriminator && (
                          <span className="font-medium text-neutral-400">#{row.discriminator}</span>
                        )}
                      </div>
                      <div className="truncate text-xs text-neutral-600 dark:text-neutral-400">{row.tenantName}</div>
                    </div>
                  </div>
                  <div className="shrink-0 text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                    {formatCredits(row.creditsCents)} cr
                  </div>
                </button>
              </Tooltip>
            </Card>
          ))}
        </div>
      )}

      <ProfilePeek
        entry={peek}
        open={peekOpen}
        onClose={() => setPeekOpen(false)}
        onOpen={() => peek && openProfile(peek)}
      />
      <ProfileModal tag={modalTag} onClose={() => setModalTag(null)} />
    </div>
  );
}
