import { useCallback, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApi } from '@/api/client';
import { useAuth } from '@/providers/AuthProvider';
import type { ManagedTeam } from '@/api/domains/adminOperations';
import { SideSheet } from '@/components/ui/SideSheet';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/Tabs';
import { Select } from '@/components/ui/Select';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Label } from '@/components/ui/Label';
import { ValidatedInput, ValidatedForm, ValidatedTextarea } from '@/components/ui/ValidatedInput';
import { Badge } from '@/components/ui/Badge';
import { useAlert } from '@/components/ui/Alert';
import { Directory, OwnerLink, useDirectorySearch } from './Directory';
import { useAdminData, credits, LoadState, gib } from './shared';
import { ReasonDialog } from './ReasonDialog';
export function Teams() {
  const { token } = useAuth();
  const api = useApi(useCallback(() => token, [token]));
  const d = useDirectorySearch();
  const [selected, setSelected] = useState<ManagedTeam | null>(null);
  const q = useAdminData(`teams-${d.page}-${d.q}`, () => api.admin.teams(d.page, d.q));
  return (
    <>
      <Directory
        title="Teams"
        description="Manage ownership, packages, memberships, and team resource pools."
        {...d}
        loading={q.loading}
        error={q.error}
        refresh={q.refresh}
        items={q.data?.items}
        total={q.data?.total ?? 0}
        placeholder="Search teams or owners"
        columns={[
          {
            label: 'Team',
            render: (t) => (
              <button className="text-left font-medium hover:underline" onClick={() => setSelected(t)}>
                {t.name}
              </button>
            ),
          },
          {
            label: 'Owner',
            render: (t) => (
              <>
                <OwnerLink id={t.ownerUserId} name={t.owner} />
                <p className="text-xs text-neutral-500">{t.email}</p>
              </>
            ),
          },
          { label: 'Package', render: (t) => <Badge>{t.packageId}</Badge> },
          {
            label: 'Members / servers',
            render: (t) => (
              <span className="font-mono">
                {t.members} / {t.servers}
              </span>
            ),
          },
          { label: 'Credits', render: (t) => <span className="font-mono">{credits(t.creditsCents)}</span> },
          {
            label: 'Actions',
            render: (t) => (
              <Button size="sm" variant="secondary" onClick={() => setSelected(t)}>
                Manage team
              </Button>
            ),
          },
        ]}
      />
      {selected && (
        <TeamSheet
          key={selected.id}
          team={selected}
          packages={q.data?.packages ?? {}}
          close={() => setSelected(null)}
          changed={q.refresh}
        />
      )}
    </>
  );
}
function TeamSheet({
  team,
  packages,
  close,
  changed,
}: {
  team: ManagedTeam;
  packages: Record<string, { memoryMb: number; diskMb: number; cpuPercent: number; serverSlots: number }>;
  close: () => void;
  changed: () => void;
}) {
  const { token } = useAuth();
  const api = useApi(useCallback(() => token, [token]));
  const { notify } = useAlert();
  const q = useAdminData(`team-${team.id}`, () => api.admin.team(team.id));
  const [tab, setTab] = useState('general');
  const [packageId, setPackage] = useState(team.packageId);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('user');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [formEpoch, setFormEpoch] = useState(0);
  const [action, setAction] = useState<string | null>(null);
  const refresh = () => {
    void q.refresh();
    changed();
  };
  const pkg = packages[packageId];
  const currentOwner = q.data?.members.find((m) => m.userId === q.data?.team.ownerUserId);
  const confirm = async (why: string) => {
    if (action === 'package') await api.admin.teamPackage(team.id, packageId, why);
    else if (action === 'owner') await api.admin.teamOwner(team.id, email, why);
    else await api.admin.teamRemove(team.id, action!, why);
    setEmail('');
  };
  return (
    <SideSheet open title="Manage team" onClose={close} closeDisabled={busy || !!action}>
      <div className="space-y-6 p-4 pt-12">
        <div className="pr-10">
          <h2 className="text-lg font-semibold">{team.name}</h2>
          <p className="mt-1 text-sm text-neutral-500">
            {currentOwner?.username ?? team.owner} · {currentOwner?.email ?? team.email}
          </p>
        </div>
        <Tabs value={tab} defaultValue="general" onValueChange={setTab}>
          <TabsList>
            <TabsTrigger value="general">General</TabsTrigger>
            <TabsTrigger value="members">Members & roles</TabsTrigger>
          </TabsList>
        </Tabs>
        <LoadState loading={!q.data && q.loading} error={q.error} retry={q.refresh} />
        {q.data &&
          (tab === 'general' ? (
            <div className="space-y-6">
              <Card className="space-y-3 p-4">
                <p className="text-sm text-neutral-500">Resource package</p>
                <Select
                  value={packageId}
                  onChange={setPackage}
                  options={Object.keys(packages).map((v) => ({ value: v, label: v }))}
                />
                {pkg && (
                  <p className="text-xs text-neutral-500">
                    {gib(pkg.memoryMb)} RAM · {gib(pkg.diskMb)} disk · {pkg.cpuPercent}% CPU · {pkg.serverSlots} servers
                  </p>
                )}
                <Button
                  variant="secondary"
                  disabled={packageId === q.data.team.packageId}
                  onClick={() => setAction('package')}
                >
                  Change package
                </Button>
              </Card>
              <div>
                <h3 className="font-semibold">Wallet & resources</h3>
                <p className="mt-1 mb-3 text-sm text-neutral-500">
                  Adjust this team’s balance or additional resource pool from its owner’s account.
                </p>
                <Link
                  className="text-sm text-brand hover:underline"
                  to={`/admin/users?user=${q.data.team.ownerUserId}&tab=teams&team=${team.id}`}
                  onClick={close}
                >
                  Manage wallet & resources
                </Link>
                <Link
                  className="ml-4 text-sm text-brand hover:underline"
                  to={`/admin/wallet?team=${team.id}`}
                  onClick={close}
                >
                  Wallet history
                </Link>
              </div>
              <div className="space-y-3 border-t border-neutral-200 pt-6 dark:border-white/10">
                <h3 className="font-semibold">Transfer ownership</h3>
                <p className="text-sm text-neutral-500">
                  The current owner becomes a member. The new owner gains control of the team, its wallet, and all
                  servers.
                </p>
                <Label htmlFor="admin-owner-email">New owner email</Label>
                <ValidatedInput
                  id="admin-owner-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Existing account email"
                />
                <Button
                  variant="secondary"
                  disabled={!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)}
                  onClick={() => setAction('owner')}
                >
                  Transfer ownership
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-6">
              <div className="space-y-3">
                {q.data.members.map((m) => (
                  <div
                    key={m.userId}
                    className="flex items-center justify-between gap-3 border-b border-neutral-200 pb-3 dark:border-white/10"
                  >
                    <div className="min-w-0">
                      <OwnerLink id={m.userId} name={m.username || m.email} />
                      <p className="truncate text-xs text-neutral-500">{m.email}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge>
                        {m.role.startsWith('role:')
                          ? (q.data!.roles.find((r) => 'role:' + r.id === m.role)?.name ?? 'Custom role')
                          : m.role}
                      </Badge>
                      {m.userId !== q.data!.team.ownerUserId && (
                        <Button size="sm" variant="ghost" onClick={() => setAction(m.userId)}>
                          Remove
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
              <ValidatedForm
                key={formEpoch}
                className="space-y-4"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (busy) return;
                  setBusy(true);
                  try {
                    await api.admin.teamMember(team.id, email, role, reason);
                    setEmail('');
                    setReason('');
                    setFormEpoch((v) => v + 1);
                    refresh();
                    notify({ type: 'success', description: 'Membership saved and recorded in activity.' });
                  } catch (error) {
                    notify({
                      type: 'error',
                      description: error instanceof Error ? error.message : 'Unable to save changes.',
                    });
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                <h3 className="font-semibold">Add or update member</h3>
                <div>
                  <Label htmlFor="admin-member-email">Account email</Label>
                  <ValidatedInput
                    id="admin-member-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    disabled={busy}
                  />
                </div>
                <div>
                  <Label htmlFor="admin-member-role">Role</Label>
                  <Select
                    id="admin-member-role"
                    value={role}
                    onChange={setRole}
                    disabled={busy}
                    options={[
                      { value: 'user', label: 'Member' },
                      { value: 'admin', label: 'Admin' },
                      ...q.data.roles.map((r) => ({ value: 'role:' + r.id, label: r.name })),
                    ]}
                  />
                </div>
                <div>
                  <Label htmlFor="admin-membership-reason">Reason</Label>
                  <ValidatedTextarea
                    id="admin-membership-reason"
                    required
                    minLength={8}
                    maxLength={512}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    disabled={busy}
                  />
                </div>
                <Button type="submit" isLoading={busy} disabled={busy || reason.trim().length < 8}>
                  Save membership
                </Button>
              </ValidatedForm>
              {q.data.roles.length > 0 && (
                <div className="space-y-3">
                  <h3 className="font-semibold">Custom roles</h3>
                  {q.data.roles.map((r) => (
                    <Card key={r.id} className="p-4">
                      <p className="text-sm font-medium">{r.name}</p>
                      <p className="mt-1 text-xs text-neutral-500">{r.description}</p>
                      <details className="mt-3 text-xs text-neutral-500">
                        <summary className="cursor-pointer">Permissions & scope</summary>
                        <pre className="mt-2 overflow-auto whitespace-pre-wrap font-mono">
                          {JSON.stringify(
                            { permissions: r.permissions, servers: r.serverIds, sections: r.dashboardSections },
                            null,
                            2,
                          )}
                        </pre>
                      </details>
                    </Card>
                  ))}
                </div>
              )}
            </div>
          ))}
      </div>
      <ReasonDialog
        open={!!action}
        title={action === 'package' ? 'Change package' : action === 'owner' ? 'Transfer ownership' : 'Remove member'}
        description={team.name}
        destructive={action !== 'package'}
        onClose={() => setAction(null)}
        onSuccess={refresh}
        onConfirm={confirm}
      />
    </SideSheet>
  );
}
