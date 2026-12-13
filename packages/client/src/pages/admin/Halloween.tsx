import { ValidatedForm, ValidatedTextarea } from '@/components/ui/ValidatedInput';
import { Label } from '@/components/ui/Label';
import { useAlert } from '@/components/ui/Alert';
import { useCallback, useState } from 'react';
import { Link } from 'react-router-dom';
import type { AdminHalloweenParticipant } from '@heliactyl/types/admin-halloween';
import { useApi } from '@/api/client';
import { useAuth } from '@/providers/AuthProvider';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Select';
import { EmptyState } from '@/components/ui/EmptyState';
import { SideSheet } from '@/components/ui/SideSheet';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/Tabs';
import { Pumpkin } from '@/components/halloween/Pumpkin';
import { cn } from '@/utils/cn';
import { useDirectorySearch } from './Directory';
import { Header, LoadState, Metric, Pager, Search, credits, number, stamp, tableClass, useAdminData } from './shared';

export function HalloweenAdmin() {
  const { token } = useAuth();
  const api = useApi(useCallback(() => token, [token]));
  const d = useDirectorySearch();
  const [filter, setFilter] = useState('all');
  const [selected, setSelected] = useState<AdminHalloweenParticipant | null>(null);
  const q = useAdminData(`halloween-${d.page}-${d.q}-${filter}`, () => api.admin.halloween(d.page, d.q, filter), true);
  const summary = q.data?.summary;
  return (
    <div className="space-y-6">
      <Header
        title="Halloween"
        description="Follow the original hunt, optional rituals, and event rewards."
        loading={q.loading}
        onRefresh={q.refresh}
      >
        {q.data && (
          <Badge tone={q.data.active ? 'success' : 'neutral'}>
            {q.data.active ? 'Active' : Date.now() < Date.parse(q.data.startsAt) ? 'Scheduled' : 'Ended'}
          </Badge>
        )}
      </Header>
      <LoadState loading={!q.data && q.loading} error={q.error} retry={q.refresh} />
      {summary && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Metric
              label="Participants"
              value={number(summary.participants)}
              hint="Includes retained records for deleted accounts"
            />
            <Metric
              label="Original hunt completed"
              value={number(summary.mainCompleted)}
              hint={`${number(summary.mainCollected)} pumpkins collected · 20 per collection`}
            />
            <Metric
              label="Bonus hunt completed"
              value={number(summary.bonusCompleted)}
              hint={`${number(summary.bonusCollected)} bonus pumpkins collected · 10 per collection`}
            />
            <Metric
              label="Credits awarded"
              value={credits(summary.awardedCents)}
              hint="Gross rewards, including placement and optional bonuses"
            />
          </div>
          <p className="text-xs text-neutral-500">
            {stamp(q.data!.startsAt)} – {stamp(q.data!.endsAt)} · Updates every 30 seconds. Totals cover the whole
            event.
          </p>
        </>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Search value={d.search} onChange={d.setSearch} placeholder="Search username, email, user or Discord ID" />
        <div className="w-full sm:w-52">
          <Select
            value={filter}
            onChange={(v) => {
              setFilter(v);
              d.setPage(1);
            }}
            options={[
              { value: 'all', label: 'All participants' },
              { value: 'main_complete', label: 'Original hunt complete' },
              { value: 'bonus_complete', label: 'Bonus hunt complete' },
              { value: 'both_complete', label: 'Both hunts complete' },
              { value: 'in_progress', label: 'Still collecting' },
              { value: 'restricted', label: 'Restricted accounts' },
            ]}
          />
        </div>
      </div>
      {q.data &&
        (q.data.items.length ? (
          <Card className="overflow-hidden border border-neutral-200 dark:border! dark:border-neutral-800">
            <div className="overflow-x-auto">
              <table className={tableClass}>
                <thead>
                  <tr>
                    {[
                      'Participant',
                      'Original hunt',
                      'Bonus hunt',
                      'Credits awarded',
                      'Last activity',
                      'Collection',
                    ].map((label) => (
                      <th key={label}>{label}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {q.data.items.map((p) => (
                    <tr key={p.id}>
                      <td>
                        <button className="block text-left font-medium hover:underline" onClick={() => setSelected(p)}>
                          {p.username || p.email || 'Deleted account'}
                        </button>
                        <p className="mt-1 max-w-56 truncate text-xs text-neutral-500">{p.email || p.id}</p>
                        <div className="mt-1 flex gap-1">
                          {p.deleted && <Badge>Deleted</Badge>}
                          {p.restricted && <Badge tone="danger">Restricted</Badge>}
                        </div>
                      </td>
                      <td>
                        <p className="font-mono tabular-nums">{p.mainFound} / 20</p>
                        <p className="mt-1 whitespace-nowrap text-xs text-neutral-500">
                          {p.rank ? `Finished #${p.rank}` : p.mainCompletedAt ? 'Marked complete' : 'In progress'}
                        </p>
                      </td>
                      <td>
                        <p className="font-mono tabular-nums">{p.bonusFound} / 10</p>
                        <p className="mt-1 whitespace-nowrap text-xs text-neutral-500">
                          {p.bonusCompletedAt ? 'Complete' : `${p.bonusUnlocked - p.bonusFound} revealed, uncollected`}
                        </p>
                      </td>
                      <td className="font-mono tabular-nums">{credits(p.awardedCents)}</td>
                      <td className="whitespace-nowrap text-xs text-neutral-500">
                        {p.lastActivityAt ? stamp(p.lastActivityAt) : '—'}
                      </td>
                      <td>
                        <Button size="sm" variant="secondary" onClick={() => setSelected(p)}>
                          View collection
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pager page={d.page} total={q.data.total} loading={q.loading} onChange={d.setPage} />
          </Card>
        ) : (
          <EmptyState
            icon={<Pumpkin className="size-6" />}
            title="No participants found"
            description="Try another search or participation filter."
          />
        ))}
      {selected && (
        <CollectionSheet key={selected.id} player={selected} close={() => setSelected(null)} changed={q.refresh} />
      )}
    </div>
  );
}

function CollectionSheet({
  player,
  close,
  changed,
}: {
  player: AdminHalloweenParticipant;
  close: () => void;
  changed: () => void;
}) {
  const { token } = useAuth();
  const api = useApi(useCallback(() => token, [token]));
  const q = useAdminData(`halloween-player-${player.id}`, () => api.admin.halloweenPlayer(player.id), true);
  return (
    <SideSheet open onClose={close} title="Pumpkin collection">
      <div className="space-y-5 p-4 pt-12">
        <header className="pr-10">
          <h2 className="text-xl font-semibold">{player.username || player.email || 'Deleted account'}</h2>
          <p className="mt-1 break-all text-sm text-neutral-500">Discord identity: {player.discordId}</p>
        </header>
        <LoadState loading={!q.data && q.loading} error={q.error} retry={q.refresh} />
        {q.data && (
          <>
            {!player.deleted && (
              <CompletionForm
                player={player}
                saved={() => {
                  void q.refresh();
                  changed();
                }}
              />
            )}
            <Tabs defaultValue="main">
              <TabsList>
                <TabsTrigger value="main">Original hunt</TabsTrigger>
                <TabsTrigger value="bonus">Bonus hunt</TabsTrigger>
                <TabsTrigger value="rewards">Rewards</TabsTrigger>
              </TabsList>
              <TabsContent value="main">
                <div className="divide-y divide-neutral-200 dark:divide-neutral-800">
                  {q.data.main.map((p) => (
                    <PumpkinRow key={p.id} name={p.id[0].toUpperCase() + p.id.slice(1)} collectedAt={p.collectedAt} />
                  ))}
                </div>
              </TabsContent>
              <TabsContent value="bonus">
                <div className="divide-y divide-neutral-200 dark:divide-neutral-800">
                  {q.data.bonus.map((p) => (
                    <PumpkinRow key={p.id} name={p.name} collectedAt={p.collectedAt} unlockedAt={p.unlockedAt} />
                  ))}
                </div>
              </TabsContent>
              <TabsContent value="rewards">
                {q.data.rewards.length ? (
                  <div className="space-y-3">
                    {q.data.rewards.map((r) => (
                      <Card key={r.type} className="p-4">
                        <p className="text-sm font-medium">
                          {r.type === 'halloween_2026_round2'
                            ? 'Bonus round 2 first-finisher prize'
                            : r.type === 'halloween_2026_round3'
                              ? 'Final round first-finisher prize'
                              : r.type === 'halloween_2026_bonus'
                                ? 'Optional bonus hunt'
                                : 'Original hunt and placement bonus'}
                        </p>
                        <p className="mt-2 font-mono text-lg">{credits(r.amountCents)} credits</p>
                        <p className="mt-1 text-xs text-neutral-500">
                          {stamp(r.createdAt)} · {r.teamName ?? 'Deleted team'}
                        </p>
                      </Card>
                    ))}
                  </div>
                ) : (
                  <EmptyState
                    title="No rewards yet"
                    description="Completion rewards will appear here after a hunt is finished."
                  />
                )}
              </TabsContent>
            </Tabs>
            {!player.deleted && (
              <Link
                className="inline-block text-sm text-brand hover:underline"
                to={`/admin/users?user=${encodeURIComponent(player.id)}`}
              >
                Open user account
              </Link>
            )}
          </>
        )}
      </div>
    </SideSheet>
  );
}
function PumpkinRow({
  name,
  collectedAt,
  unlockedAt,
}: {
  name: string;
  collectedAt: string | null;
  unlockedAt?: string | null;
}) {
  return (
    <div className="flex items-start gap-3 py-3">
      <Pumpkin className={cn('mt-0.5 size-4 shrink-0', collectedAt ? 'text-brand' : 'text-neutral-400')} />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">{name}</p>
        <p className="mt-1 text-xs text-neutral-500">
          {collectedAt
            ? `Collected ${stamp(collectedAt)}`
            : unlockedAt
              ? `Revealed ${stamp(unlockedAt)}`
              : 'Not collected'}
        </p>
      </div>
      <Badge tone={collectedAt ? 'success' : 'neutral'}>
        {collectedAt ? 'Found' : unlockedAt ? 'Revealed' : 'Missing'}
      </Badge>
    </div>
  );
}

function CompletionForm({ player, saved }: { player: AdminHalloweenParticipant; saved: () => void }) {
  const { token } = useAuth();
  const api = useApi(useCallback(() => token, [token]));
  const { notify } = useAlert();
  const [open, setOpen] = useState(false);
  const [hunt, setHunt] = useState<'main' | 'bonus' | 'both'>('main');
  const [award, setAward] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <details
      open={open}
      onToggle={(e) => setOpen(e.currentTarget.open)}
      className="rounded-lg border border-neutral-200 p-4 dark:border-neutral-800"
    >
      <summary className="cursor-pointer text-sm font-semibold">Mark complete</summary>
      {open && (
        <ValidatedForm
          className="mt-4 space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            if (busy || reason.trim().length < 8) return;
            setBusy(true);
            try {
              const result = await api.admin.completeHalloween(player.id, {
                hunt,
                awardCredits: award,
                reason: reason.trim(),
              });
              notify({
                type: 'success',
                title: 'Completion saved',
                description: result.awardedCents
                  ? `${credits(result.awardedCents)} credits awarded. The action is recorded in admin activity.`
                  : 'Completion recorded. No additional credits awarded.',
              });
              setOpen(false);
              setReason('');
              saved();
            } catch (error) {
              notify({
                type: 'error',
                title: 'Could not mark complete',
                description: error instanceof Error ? error.message : 'Please try again.',
              });
            } finally {
              setBusy(false);
            }
          }}
        >
          <div>
            <Label htmlFor="admin-halloween-hunt">Hunt</Label>
            <Select
              id="admin-halloween-hunt"
              value={hunt}
              disabled={busy}
              onChange={(v) => setHunt(v as 'main' | 'bonus' | 'both')}
              options={[
                { value: 'main', label: 'Original hunt — 20 pumpkins' },
                { value: 'bonus', label: 'Bonus hunt — 10 pumpkins' },
                { value: 'both', label: 'Both hunts — all 30 pumpkins' },
              ]}
            />
          </div>
          <div>
            <Label htmlFor="admin-halloween-award">Credits</Label>
            <Select
              id="admin-halloween-award"
              value={award ? 'award' : 'none'}
              disabled={busy}
              onChange={(v) => setAward(v === 'award')}
              options={[
                { value: 'none', label: 'Complete without awarding credits' },
                {
                  value: 'award',
                  label: `Award unpaid standard rewards — up to ${hunt === 'both' ? 900 : hunt === 'main' ? 500 : 400} credits`,
                  disabled: player.restricted,
                },
              ]}
            />
          </div>
          <p className="text-xs text-neutral-500">
            Manual completions stay outside competitive rankings. Only unpaid standard rewards are awarded. Credits can
            be awarded later by repeating this action with rewards enabled.
          </p>
          {player.restricted && (
            <p className="text-xs text-neutral-500">
              This account is restricted; completion is available without credits.
            </p>
          )}
          <div>
            <Label htmlFor="admin-halloween-reason">Reason</Label>
            <ValidatedTextarea
              id="admin-halloween-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              required
              minLength={8}
              maxLength={512}
              disabled={busy}
              placeholder="Explain why this collection is being completed"
            />
          </div>
          <div className="flex justify-end">
            <Button type="submit" isLoading={busy} disabled={reason.trim().length < 8}>
              Mark complete
            </Button>
          </div>
        </ValidatedForm>
      )}
    </details>
  );
}
