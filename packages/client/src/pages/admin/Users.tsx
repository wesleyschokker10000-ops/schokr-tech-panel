import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useApi } from '@/api/client';
import { useAuth } from '@/providers/AuthProvider';
import type { AdminTeam } from '@/api/domains/admin';
import { useAlert } from '@/components/ui/Alert';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Avatar } from '@/components/ui/Avatar';
import { SideSheet } from '@/components/ui/SideSheet';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/Tabs';
import { Select } from '@/components/ui/Select';
import { Label } from '@/components/ui/Label';
import { ValidatedInput, ValidatedTextarea } from '@/components/ui/ValidatedInput';
import { EmptyState } from '@/components/ui/EmptyState';
import { Header, Search, Pager, LoadState, useAdminData, number, credits, gib, stamp, tableClass } from './shared';
import { ReasonDialog } from './ReasonDialog';
import { UserSecurity } from './UserSecurity';

export function Users() {
  const { token } = useAuth();
  const api = useApi(useCallback(() => token, [token]));
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  useEffect(() => {
    const timer = setTimeout(() => {
      setQ(search);
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [search]);
  const data = useAdminData(`users-${page}-${q}`, () => api.admin.users(page, q));
  const selected = params.get('user');
  return (
    <div className="space-y-6">
      <Header
        title="Users"
        description="Find an account, review its teams, and manage access or resources."
        loading={data.loading}
        onRefresh={data.refresh}
      />
      <Search value={search} onChange={setSearch} placeholder="Username, email, account or Discord ID" />
      <LoadState loading={!data.data && data.loading} error={data.error} retry={data.refresh} />
      {data.data &&
        (data.data.items.length ? (
          <Card className="overflow-hidden border border-neutral-200 dark:border! dark:border-neutral-800">
            <div className="overflow-x-auto">
              <table className={tableClass}>
                <thead>
                  <tr>
                    <th>User</th>
                    <th>Access</th>
                    <th>Teams / servers</th>
                    <th className="text-right">Credits</th>
                    <th>Joined</th>
                  </tr>
                </thead>
                <tbody>
                  {data.data.items.map((u) => (
                    <tr key={u.id} className="hover:bg-neutral-100/50 dark:hover:bg-white/[.02]">
                      <td>
                        <button className="flex items-center gap-3 text-left" onClick={() => setParams({ user: u.id })}>
                          <Avatar
                            size={28}
                            username={u.username}
                            email={u.email}
                            imageUrl={u.avatarUrl}
                            className="rounded-md"
                          />
                          <div>
                            <p className="font-medium">{u.username || 'Unnamed user'}</p>
                            <p className="text-xs text-neutral-500">{u.email}</p>
                          </div>
                        </button>
                      </td>
                      <td>
                        <div className="flex flex-wrap gap-1">
                          <Badge tone={u.banned ? 'danger' : 'neutral'}>{u.banned ? 'Suspended' : 'Active'}</Badge>
                          {!!u.isAdmin && <Badge tone="brand">Staff</Badge>}
                          {!!u.economyLocked && <Badge tone="warning">Economy locked</Badge>}
                        </div>
                      </td>
                      <td>
                        {number(u.teams)} / {number(u.servers)}
                      </td>
                      <td className="text-right font-mono">{credits(u.creditsCents)}</td>
                      <td className="whitespace-nowrap text-xs text-neutral-500">{stamp(u.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pager page={page} total={data.data.total} loading={data.loading} onChange={setPage} />
          </Card>
        ) : (
          <EmptyState title="No users found" description="Try another username or email." />
        ))}
      {selected && <UserSheet key={selected} id={selected} close={() => setParams({})} changed={data.refresh} />}
    </div>
  );
}
function UserSheet({ id, close, changed }: { id: string; close: () => void; changed: () => void }) {
  const { token, user: actor } = useAuth();
  const api = useApi(useCallback(() => token, [token]));
  const q = useAdminData(`user-${id}`, () => api.admin.user(id));
  const [sheetParams] = useSearchParams();
  const [tab, setTab] = useState(
    ['teams', 'security'].includes(sheetParams.get('tab') || '') ? sheetParams.get('tab')! : 'account',
  );
  const [teamId, setTeamId] = useState(sheetParams.get('team') || '');
  const [action, setAction] = useState<'suspend' | 'unlock' | null>(null);
  const team = q.data?.teams.find((t) => t.id === teamId) ?? q.data?.teams[0];
  const user = q.data?.user;
  const refresh = () => {
    void q.refresh();
    changed();
  };
  return (
    <SideSheet open onClose={close} title="User details">
      <div className="p-4 pt-12">
        <LoadState loading={!q.data && q.loading} error={q.error} retry={q.refresh} />
        {user && (
          <div className="space-y-6">
            <div className="flex items-center gap-3">
              <Avatar
                size={40}
                username={user.username}
                email={user.email}
                imageUrl={user.avatarUrl}
                className="rounded-md"
              />
              <div>
                <h2 className="text-lg font-semibold tracking-tight">{user.username || 'Unnamed user'}</h2>
                <p className="text-sm text-neutral-500">{user.email}</p>
              </div>
            </div>
            <Tabs defaultValue="account" value={tab} onValueChange={setTab}>
              <TabsList>
                <TabsTrigger value="account">Account</TabsTrigger>
                <TabsTrigger value="teams">Wallet & resources</TabsTrigger>
                <TabsTrigger value="security">Security</TabsTrigger>
              </TabsList>
            </Tabs>
            {tab === 'security' ? (
              <UserSecurity key={id} id={id} />
            ) : tab === 'account' ? (
              <div className="space-y-5">
                <Card className="p-4">
                  <dl className="space-y-4 text-sm">
                    <div className="flex justify-between gap-3">
                      <dt className="text-neutral-500">Access</dt>
                      <dd>
                        <Badge tone={user.banned ? 'danger' : 'neutral'}>{user.banned ? 'Suspended' : 'Active'}</Badge>
                      </dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-neutral-500">Joined</dt>
                      <dd className="text-right">{stamp(user.createdAt)}</dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-neutral-500">Teams owned</dt>
                      <dd>{q.data?.teams.length}</dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-neutral-500">Servers</dt>
                      <dd>{q.data?.servers.length}</dd>
                    </div>
                  </dl>
                </Card>
                {!!user.banned && user.bannedReason && <p className="text-sm text-neutral-500">{user.bannedReason}</p>}
                <TeamLimit userId={id} maximum={user.maxTenants ?? null} changed={refresh} />
                <div>
                  <h3 className="font-semibold">Account access</h3>
                  <p className="mt-1 mb-3 text-sm text-neutral-500">
                    Suspension blocks console access and ends active sessions. Server suspension is managed separately.
                  </p>
                  <Button
                    variant={user.banned ? 'secondary' : 'destructive'}
                    disabled={!!user.isAdmin || id === actor?.id}
                    onClick={() => setAction('suspend')}
                  >
                    {user.banned ? 'Unsuspend account' : 'Suspend account'}
                  </Button>
                  {!!user.isAdmin && (
                    <p className="mt-2 text-xs text-neutral-500">
                      Staff accounts are protected from account suspension here.
                    </p>
                  )}
                </div>
                {!!user.economyLocked && (
                  <Card className="p-4">
                    <Badge tone="warning">Economy locked</Badge>
                    <p className="my-3 text-sm text-neutral-500">
                      {String(
                        (user as typeof user & { economyLockReason?: string }).economyLockReason ||
                          'This account requires a staff review.',
                      )}
                    </p>
                    <Button variant="secondary" onClick={() => setAction('unlock')}>
                      Resolve economy lock
                    </Button>
                  </Card>
                )}
                <div>
                  <h3 className="mb-3 font-semibold">Servers</h3>
                  {q.data?.servers.map((s) => (
                    <Link
                      key={s.id}
                      to={`/admin/servers?q=${encodeURIComponent(s.name)}`}
                      onClick={close}
                      className="flex items-center justify-between border-b border-neutral-200 py-3 text-sm dark:border-white/5"
                    >
                      <span>{s.name}</span>
                      <span className="text-neutral-500">{gib(s.memoryMb)}</span>
                    </Link>
                  ))}
                </div>
              </div>
            ) : (
              <div className="space-y-5">
                {q.data?.teams.length ? (
                  <>
                    <div>
                      <Label htmlFor="admin-wallet-team">Team wallet</Label>
                      <Select
                        id="admin-wallet-team"
                        value={team?.id || ''}
                        onChange={setTeamId}
                        options={q.data.teams.map((t) => ({ value: t.id, label: t.name }))}
                      />
                    </div>
                    {team && <TeamEditor key={team.id} team={team} changed={refresh} />}
                  </>
                ) : (
                  <EmptyState
                    title="No owned teams"
                    description="Credits and resource pools belong to a team. This user does not own one yet."
                  />
                )}
              </div>
            )}
          </div>
        )}
        {user && (
          <ReasonDialog
            open={!!action}
            title={action === 'unlock' ? 'Resolve economy lock' : user.banned ? 'Unsuspend account' : 'Suspend account'}
            description={user.username || user.email || id}
            destructive={action === 'suspend' && !user.banned}
            onClose={() => setAction(null)}
            onSuccess={refresh}
            onConfirm={(reason) =>
              action === 'unlock' ? api.admin.unlock(id, reason) : api.admin.userSuspension(id, !user.banned, reason)
            }
          />
        )}
      </div>
    </SideSheet>
  );
}
function TeamEditor({ team, changed }: { team: AdminTeam; changed: () => void }) {
  const { token } = useAuth();
  const api = useApi(useCallback(() => token, [token]));
  const { notify } = useAlert();
  const [operation, setOperation] = useState<'add' | 'remove' | 'set'>('add');
  const [amount, setAmount] = useState('');
  const [creditEpoch, setCreditEpoch] = useState(0);
  const [creditReason, setCreditReason] = useState('');
  const [resourceReason, setResourceReason] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [extras, setExtras] = useState({
    extraMemoryMb: String(team.extraMemoryMb),
    extraDiskMb: String(team.extraDiskMb),
    extraCpuPercent: String(team.extraCpuPercent),
    extraServerSlots: String(team.extraServerSlots),
  });
  const replay = useRef<{ body: string; key: string } | null>(null);
  useEffect(() => {
    setExtras({
      extraMemoryMb: String(team.extraMemoryMb),
      extraDiskMb: String(team.extraDiskMb),
      extraCpuPercent: String(team.extraCpuPercent),
      extraServerSlots: String(team.extraServerSlots),
    });
  }, [team]);
  const save = async (kind: string, run: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(kind);
    try {
      await run();
      notify({ type: 'success', description: 'Change saved and recorded in activity.' });
      changed();
    } catch (e) {
      notify({ type: 'error', description: e instanceof Error ? e.message : 'Unable to save changes.' });
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="space-y-6">
      <Card className="p-4">
        <p className="text-sm text-neutral-500">Available credits</p>
        <p className="mt-1 font-mono text-2xl">{credits(team.creditsCents)}</p>
        <p className="mt-2 text-xs text-neutral-500">
          Package: {team.packageId} · {team.servers} servers
        </p>
      </Card>
      <form
        key={creditEpoch}
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void save('credits', async () => {
            const body = {
              action: operation,
              amountCents: Math.round(Number(amount) * 100),
              reason: creditReason.trim(),
            };
            const fingerprint = JSON.stringify(body);
            if (replay.current?.body !== fingerprint) replay.current = { body: fingerprint, key: crypto.randomUUID() };
            await api.admin.credits(team.id, body, replay.current.key);
            replay.current = null;
            setAmount('');
            setCreditReason('');
            setCreditEpoch((v) => v + 1);
          });
        }}
      >
        <h3 className="font-semibold">Adjust credits</h3>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label htmlFor="admin-credit-action">Action</Label>
            <Select
              id="admin-credit-action"
              value={operation}
              onChange={(v) => setOperation(v as typeof operation)}
              options={[
                { value: 'add', label: 'Add credits' },
                { value: 'remove', label: 'Remove credits' },
                { value: 'set', label: 'Set balance' },
              ]}
            />
          </div>
          <div>
            <Label htmlFor="admin-credit-amount">Credits</Label>
            <ValidatedInput
              id="admin-credit-amount"
              type="number"
              required
              min={operation === 'set' ? 0 : 0.01}
              max={1000000}
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              disabled={!!busy}
            />
          </div>
        </div>
        <div>
          <Label htmlFor="admin-credit-reason">Reason</Label>
          <ValidatedTextarea
            id="admin-credit-reason"
            required
            minLength={8}
            maxLength={512}
            value={creditReason}
            onChange={(e) => setCreditReason(e.target.value)}
            disabled={!!busy}
          />
        </div>
        <Button
          type="submit"
          isLoading={busy === 'credits'}
          disabled={!!busy || !amount || creditReason.trim().length < 8}
        >
          Apply adjustment
        </Button>
      </form>
      <form
        className="space-y-4 border-t border-neutral-200 pt-6 dark:border-white/10"
        onSubmit={(e) => {
          e.preventDefault();
          void save('resources', async () => {
            await api.admin.resources(team.id, {
              extraMemoryMb: Number(extras.extraMemoryMb),
              extraDiskMb: Number(extras.extraDiskMb),
              extraCpuPercent: Number(extras.extraCpuPercent),
              extraServerSlots: Number(extras.extraServerSlots),
              reason: resourceReason.trim(),
            });
            setResourceReason('');
          });
        }}
      >
        <h3 className="font-semibold">Resource pool</h3>
        <p className="text-sm text-neutral-500">
          Additional resources on top of this team’s package. Existing server limits stay unchanged.
        </p>
        {team.base && (
          <p className="text-xs text-neutral-500">
            Base: {gib(team.base.memoryMb)} RAM · {gib(team.base.diskMb)} disk · {team.base.cpuPercent}% CPU ·{' '}
            {team.base.serverSlots} servers
          </p>
        )}
        <div className="grid grid-cols-2 gap-3">
          {(
            [
              ['extraMemoryMb', 'Additional RAM (MiB)'],
              ['extraDiskMb', 'Additional disk (MiB)'],
              ['extraCpuPercent', 'Additional CPU (%)'],
              ['extraServerSlots', 'Additional server slots'],
            ] as const
          ).map(([key, label]) => (
            <div key={key}>
              <Label htmlFor={'admin-' + key}>{label}</Label>
              <ValidatedInput
                id={'admin-' + key}
                type="number"
                required
                min={0}
                max={key === 'extraServerSlots' ? 10000 : 10000000}
                step="1"
                value={extras[key]}
                onChange={(e) => setExtras((s) => ({ ...s, [key]: e.target.value }))}
                disabled={!!busy}
              />
            </div>
          ))}
        </div>
        <div>
          <Label htmlFor="admin-resource-reason">Reason</Label>
          <ValidatedTextarea
            id="admin-resource-reason"
            required
            minLength={8}
            maxLength={512}
            value={resourceReason}
            onChange={(e) => setResourceReason(e.target.value)}
            disabled={!!busy}
          />
        </div>
        <Button type="submit" isLoading={busy === 'resources'} disabled={!!busy || resourceReason.trim().length < 8}>
          Save resource pool
        </Button>
      </form>
    </div>
  );
}

function TeamLimit({ userId, maximum, changed }: { userId: string; maximum: number | null; changed: () => void }) {
  const { token } = useAuth();
  const api = useApi(useCallback(() => token, [token]));
  const { notify } = useAlert();
  const [value, setValue] = useState(maximum == null ? '' : String(maximum));
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [epoch, setEpoch] = useState(0);
  return (
    <details className="rounded-lg border border-neutral-200 p-4 dark:border-white/10">
      <summary className="cursor-pointer text-sm font-medium">Owned team limit</summary>
      <form
        key={epoch}
        className="mt-4 space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          setBusy(true);
          try {
            await api.admin.teamLimit(userId, value === '' ? null : Number(value), reason);
            setReason('');
            setEpoch((v) => v + 1);
            changed();
            notify({ type: 'success', description: 'Change saved and recorded in activity.' });
          } catch (error) {
            notify({ type: 'error', description: error instanceof Error ? error.message : 'Unable to save changes.' });
          } finally {
            setBusy(false);
          }
        }}
      >
        <div>
          <Label htmlFor="admin-team-maximum">Maximum owned teams</Label>
          <ValidatedInput
            id="admin-team-maximum"
            type="number"
            min={0}
            max={1000}
            step="1"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="Use default"
            disabled={busy}
          />
          <p className="mt-2 text-xs text-neutral-500">
            Leave empty to use the default limit. Existing teams are retained.
          </p>
        </div>
        <div>
          <Label htmlFor="admin-team-limit-reason">Reason</Label>
          <ValidatedTextarea
            id="admin-team-limit-reason"
            required
            minLength={8}
            maxLength={512}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            disabled={busy}
          />
        </div>
        <Button type="submit" variant="secondary" isLoading={busy} disabled={busy || reason.trim().length < 8}>
          Save limit
        </Button>
      </form>
    </details>
  );
}
