import { useCallback, useEffect, useRef, useState } from 'react';
import type { HalloweenRoundStatus, HalloweenRoundsStatus } from '@heliactyl/types/halloween';
import { useAuth } from '@/providers/AuthProvider';
import { useApi } from '@/api/client';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Label } from '@/components/ui/Label';
import { SideSheet } from '@/components/ui/SideSheet';
import { useAlert } from '@/components/ui/Alert';
import { LoadingCards } from '@/components/ui/Skeleton';

export function countdown(milliseconds: number) {
  const seconds = Math.max(0, Math.ceil(milliseconds / 1000));
  const days = Math.floor(seconds / 86400),
    hours = Math.floor((seconds % 86400) / 3600),
    minutes = Math.floor((seconds % 3600) / 60);
  return `${days}d ${String(hours).padStart(2, '0')}h ${String(minutes).padStart(2, '0')}m ${String(seconds % 60).padStart(2, '0')}s`;
}
export function HalloweenRounds() {
  const { token } = useAuth();
  const api = useApi(useCallback(() => token, [token]));
  const { data, loading, error, refresh } = useRoundData(api.halloween.rounds, token);
  const openingCheck = useRef(Number.NEGATIVE_INFINITY);
  const [selected, setSelected] = useState<string | null>(null);
  const [ticks, setTicks] = useState(0);
  const [clock, setClock] = useState({ at: Date.now(), server: Date.now() });
  useEffect(() => {
    if (data) setClock({ at: performance.now(), server: Date.parse(data.serverNow) });
  }, [data]);
  useEffect(() => {
    const timer = setInterval(() => setTicks((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, []);
  const now = clock.server + Math.max(0, performance.now() - clock.at);
  useEffect(() => {
    if (loading || !data) return;
    if (
      data.rounds.some((r) => r.state === 'scheduled' && Date.parse(r.startsAt) <= now) &&
      performance.now() - openingCheck.current >= 5000
    ) {
      openingCheck.current = performance.now();
      void refresh();
    }
  }, [ticks, data, loading, refresh, now]);
  if (!data)
    return error ? (
      <Card className="p-5">
        <p role="alert" className="text-sm">
          {error}
        </p>
        <Button variant="secondary" className="mt-3" onClick={() => void refresh()}>
          Try again
        </Button>
      </Card>
    ) : (
      <LoadingCards count={2} />
    );
  const round = data.rounds.find((r) => r.id === selected);
  return (
    <section className="space-y-4" aria-label="Upcoming bonus rounds">
      <div>
        <h2 className="text-xl font-semibold">The next doors</h2>
        <p className="mt-1 text-sm text-neutral-500">
          Two new ten-stage hunts. Only the first finisher of each round takes its prize. Each stage unlocks the next.
        </p>
      </div>
      {error && (
        <div role="alert" className="rounded-lg border border-red-500/20 p-4 text-sm">
          <p>{error}</p>
          <Button variant="secondary" className="mt-3" onClick={() => void refresh()}>
            Refresh rounds
          </Button>
        </div>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        {data.rounds.map((r) => {
          const remaining = Date.parse(r.startsAt) - now;
          const winner = r.leaderboard[0];
          return (
            <Card key={r.id} className="overflow-hidden">
              <CardHeader>
                <div className="mb-3 flex items-center justify-between gap-3">
                  <Badge>{r.number === 3 ? 'Final round' : 'Bonus round 2'}</Badge>
                  <span className="font-mono text-sm text-brand">{(r.prizeCents / 100).toLocaleString()} credits</span>
                </div>
                <CardTitle>{r.title}</CardTitle>
                <CardDescription>
                  {r.number === 2
                    ? 'Layered ciphers, recovered keys, and a final seal.'
                    : 'An extra outer ward on every inscription, followed by the final combined puzzle.'}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <p className="text-xs text-neutral-500">{r.number === 2 ? '27' : '31'} October 2026 · 13:00 GMT</p>
                {r.state === 'scheduled' ? (
                  <>
                    <p
                      role="timer"
                      aria-label={`Round ${r.number} countdown`}
                      className="mt-4 font-mono text-xl tabular-nums tracking-tight sm:text-2xl"
                    >
                      {countdown(remaining)}
                    </p>
                    <p className="mt-3 text-xs text-neutral-500">
                      The door opens for everyone at the same time. Clues remain sealed until then.
                    </p>
                  </>
                ) : (
                  <div className="mt-4 space-y-3">
                    <p className="text-sm">
                      {r.completedAt
                        ? `Completed #${r.rank}${r.awardedCents ? ` · ${(r.awardedCents / 100).toLocaleString()} credits awarded` : ''}`
                        : `${r.stage} / ${r.total} seals opened`}
                    </p>
                    {winner && (
                      <p className="text-xs text-neutral-500">
                        Prize claimed by {winner.username}. You can still finish for a place on this round’s
                        leaderboard.
                      </p>
                    )}
                    {r.state === 'ended' && !r.completedAt && (
                      <p className="text-xs text-neutral-500">This round has ended.</p>
                    )}
                    {r.state === 'unavailable' && (
                      <p className="text-xs text-neutral-500">This round is temporarily unavailable.</p>
                    )}
                  </div>
                )}
                <Button
                  className="mt-5"
                  variant="secondary"
                  disabled={
                    r.state === 'scheduled' || r.state === 'unavailable' || (r.state === 'ended' && !r.completedAt)
                  }
                  onClick={() => setSelected(r.id)}
                >
                  {r.state === 'scheduled'
                    ? 'Opens soon'
                    : r.completedAt
                      ? 'View result'
                      : r.stage
                        ? 'Continue hunt'
                        : 'Enter hunt'}
                </Button>
              </CardContent>
            </Card>
          );
        })}
      </div>
      {round && <RoundSheet key={round.id} round={round} close={() => setSelected(null)} refresh={refresh} />}
    </section>
  );
}
function RoundSheet({
  round,
  close,
  refresh,
}: {
  round: HalloweenRoundStatus;
  close: () => void;
  refresh: () => Promise<void>;
}) {
  const { token, user } = useAuth();
  const api = useApi(useCallback(() => token, [token]));
  const { notify } = useAlert();
  const [answer, setAnswer] = useState(''),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState('');
  useEffect(() => {
    setAnswer('');
    setMessage('');
  }, [round.stage]);
  return (
    <SideSheet open onClose={close} closeDisabled={busy} title={`Bonus round ${round.number}`}>
      <div className="space-y-6 p-5 sm:p-6">
        <header className="pr-10">
          <p className="text-xs text-neutral-500">
            Bonus round {round.number}
            {round.number === 3 ? ' · Finale' : ''}
          </p>
          <h2 className="mt-2 text-xl font-semibold">{round.title}</h2>
          <p className="mt-2 text-sm text-neutral-500">
            First finisher: {(round.prizeCents / 100).toLocaleString()} credits. Later finishers receive a leaderboard
            place. No purchases or server changes needed.
          </p>
        </header>
        {round.completedAt ? (
          <Card className="p-5">
            <h3 className="font-semibold">The door is open</h3>
            <p className="mt-2 text-sm">
              You finished #{round.rank}.
              {round.awardedCents
                ? ` ${(round.awardedCents / 100).toLocaleString()} credits were added to your personal team.`
                : ' The first-finisher prize has already been claimed.'}
            </p>
          </Card>
        ) : (
          round.clue && (
            <>
              <div className="flex items-center justify-between gap-3">
                <Badge>
                  Seal {round.stage + 1} of {round.total}
                </Badge>
                <span className="text-xs text-neutral-500">Five answer attempts per minute</span>
              </div>
              <Card className="p-4 sm:p-5">
                <h3 className="font-semibold">{round.clue.title}</h3>
                <p className="mt-4 whitespace-pre-wrap break-words font-mono text-sm leading-7">{round.clue.text}</p>
              </Card>
              <form
                className="space-y-3"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (busy || !answer.trim()) return;
                  setBusy(true);
                  setMessage('');
                  try {
                    const result = await api.halloween.submitRound(round.id, round.stage, answer);
                    if (!result.correct) {
                      setMessage('The seal stays closed. Recheck your method and recovered key.');
                      return;
                    }
                    notify({
                      type: 'success',
                      title: result.completed ? 'The hunt is complete' : 'Seal opened',
                      description: result.awardedCents
                        ? `${(result.awardedCents / 100).toLocaleString()} credits awarded. You were first.`
                        : result.completed
                          ? `You finished #${result.rank}.`
                          : 'The next inscription is ready.',
                    });
                    await refresh();
                  } catch (error) {
                    setMessage(error instanceof Error ? error.message : 'Unable to check this key.');
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                <div>
                  <Label htmlFor={`round-answer-${round.id}`}>Recovered key</Label>
                  <Input
                    id={`round-answer-${round.id}`}
                    value={answer}
                    onChange={(e) => setAnswer(e.target.value)}
                    maxLength={128}
                    autoComplete="off"
                    autoCapitalize="characters"
                    spellCheck={false}
                    required
                    disabled={busy || !user?.discordId}
                    placeholder="Enter your answer"
                  />
                </div>
                <p className="text-xs text-neutral-500">
                  Letter case, spaces and hyphens are ignored. Keep your recovered keys for later seals.
                </p>
                {!user?.discordId && (
                  <p className="text-sm text-brand">Link Discord in Account settings before entering.</p>
                )}
                {message && (
                  <p role="alert" className="text-sm text-red-600 dark:text-red-400">
                    {message}
                  </p>
                )}
                <Button type="submit" isLoading={busy} disabled={!answer.trim() || !user?.discordId}>
                  Try key
                </Button>
              </form>
            </>
          )
        )}
        <Button variant="ghost" disabled={busy} onClick={() => void refresh()}>
          Refresh progress
        </Button>
        {!!round.solvedKeys.length && (
          <details>
            <summary className="cursor-pointer text-sm font-medium">Your recovered keys</summary>
            <ol className="mt-3 space-y-2 font-mono text-sm">
              {round.solvedKeys.map((key, i) => (
                <li key={key}>
                  {String(i + 1).padStart(2, '0')} · {key}
                </li>
              ))}
            </ol>
          </details>
        )}
        {!!round.leaderboard.length && (
          <section className="space-y-3">
            <h3 className="text-sm font-semibold">This round’s finishers</h3>
            {round.leaderboard.map((p) => (
              <div key={p.rank} className="flex items-center justify-between gap-3 text-sm">
                <span>
                  #{p.rank} · {p.username}
                </span>
                <span className="font-mono text-xs text-neutral-500">
                  {p.awardedCents ? `${(p.awardedCents / 100).toLocaleString()} credits` : 'Completed'}
                </span>
              </div>
            ))}
          </section>
        )}
      </div>
    </SideSheet>
  );
}

function useRoundData(load: () => Promise<HalloweenRoundsStatus>, token: string | null) {
  const ref = useRef(load);
  ref.current = load;
  const sequence = useRef(0);
  const [data, setData] = useState<HalloweenRoundsStatus | null>(null);
  const [loading, setLoading] = useState(true),
    [error, setError] = useState('');
  const refresh = useCallback(async () => {
    const run = ++sequence.current;
    setLoading(true);
    setError('');
    try {
      const result = await ref.current();
      if (run === sequence.current) setData(result);
    } catch (e) {
      if (run === sequence.current) setError(e instanceof Error ? e.message : 'Unable to load the rounds.');
    } finally {
      if (run === sequence.current) setLoading(false);
    }
  }, []);
  useEffect(() => {
    setData(null);
    void refresh();
    const onFocus = () => {
      if (!document.hidden) void refresh();
    };
    const invalidate = () => {
      sequence.current++;
    };
    const timer = setInterval(onFocus, 30000);
    window.addEventListener('focus', onFocus);
    return () => {
      invalidate();
      clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [refresh, token]);
  return { data, loading, error, refresh };
}
