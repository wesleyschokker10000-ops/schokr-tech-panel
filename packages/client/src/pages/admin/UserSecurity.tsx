import { useCallback, useState } from 'react';
import { useApi } from '@/api/client';
import { useAuth } from '@/providers/AuthProvider';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Label } from '@/components/ui/Label';
import { Badge } from '@/components/ui/Badge';
import { ValidatedForm, ValidatedInput, ValidatedTextarea } from '@/components/ui/ValidatedInput';
import { useAlert } from '@/components/ui/Alert';
import { LoadState, stamp, useAdminData } from './shared';
import { ReasonDialog } from './ReasonDialog';

export function UserSecurity({ id }: { id: string }) {
  const { token, user: actor } = useAuth();
  const api = useApi(useCallback(() => token, [token]));
  const q = useAdminData(`security-${id}`, () => api.admin.userSecurity(id));
  const { notify } = useAlert();
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [revoke, setRevoke] = useState<string | null>(null);
  const self = id === actor?.id;
  async function save(kind: string, action: () => Promise<unknown>, done: () => void) {
    if (busy) return;
    setBusy(kind);
    try {
      await action();
      done();
      void q.refresh();
      notify({ type: 'success', description: 'Change saved and recorded in activity.' });
    } catch (e) {
      notify({ type: 'error', description: e instanceof Error ? e.message : 'Unable to save changes.' });
    } finally {
      setBusy(null);
    }
  }
  return (
    <div className="space-y-5">
      <LoadState loading={!q.data && q.loading} error={q.error} retry={q.refresh} />
      {q.data && (
        <>
          <Card className="p-4 space-y-3">
            <h3 className="font-semibold">Sign-in methods</h3>
            <div className="flex flex-wrap gap-2">
              <Badge>{q.data.identity.hasPassword ? 'Password enabled' : 'No local password'}</Badge>
              {q.data.identity.discordId && <Badge>Discord linked</Badge>}
              {q.data.identity.googleLinked && <Badge>Google linked</Badge>}
            </div>
            <dl className="space-y-2 text-xs">
              <div>
                <dt className="text-neutral-500">Account ID</dt>
                <dd className="break-all font-mono mt-1">{id}</dd>
              </div>
              {q.data.identity.discordId && (
                <div>
                  <dt className="text-neutral-500">Discord ID</dt>
                  <dd className="font-mono mt-1">{q.data.identity.discordId}</dd>
                </div>
              )}
            </dl>
          </Card>
          <Card className="p-4">
            <h3 className="font-semibold">Set password</h3>
            <p className="mt-1 mb-4 text-sm text-neutral-500">
              Resetting the password signs this user out of all console sessions.
            </p>
            {self ? (
              <p className="text-sm text-neutral-500">Change your own password in Account settings.</p>
            ) : (
              <ValidatedForm
                className="space-y-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (password !== confirmation) return;
                  void save(
                    'password',
                    () => api.admin.resetPassword(id, { password, confirmation, currentPassword, reason }),
                    () => {
                      setPassword('');
                      setConfirmation('');
                      setCurrentPassword('');
                      setReason('');
                    },
                  );
                }}
              >
                <div>
                  <Label htmlFor="admin-new-password">New password</Label>
                  <ValidatedInput
                    id="admin-new-password"
                    type="password"
                    autoComplete="new-password"
                    required
                    minLength={8}
                    maxLength={128}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    disabled={!!busy}
                  />
                </div>
                <div>
                  <Label htmlFor="admin-confirm-password">Confirm password</Label>
                  <ValidatedInput
                    id="admin-confirm-password"
                    type="password"
                    autoComplete="new-password"
                    required
                    minLength={8}
                    maxLength={128}
                    value={confirmation}
                    onChange={(e) => setConfirmation(e.target.value)}
                    validate={(v) => (v === password ? undefined : 'Passwords do not match.')}
                    disabled={!!busy}
                  />
                </div>
                <div>
                  <Label htmlFor="admin-current-password">Your current password</Label>
                  <ValidatedInput
                    id="admin-current-password"
                    type="password"
                    autoComplete="current-password"
                    required
                    maxLength={128}
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    disabled={!!busy}
                  />
                </div>
                <div>
                  <Label htmlFor="admin-reset-reason">Reason</Label>
                  <ValidatedTextarea
                    id="admin-reset-reason"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    required
                    minLength={8}
                    maxLength={512}
                    disabled={!!busy}
                  />
                </div>
                <div className="flex justify-end">
                  <Button type="submit" disabled={!!busy} isLoading={busy === 'password'}>
                    Set password
                  </Button>
                </div>
              </ValidatedForm>
            )}
          </Card>
          <Card className="p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="font-semibold">
                <span>Active sessions</span> ({q.data.totalSessions})
              </h3>
              <Button
                size="sm"
                variant="secondary"
                disabled={self || !q.data.totalSessions || !!busy}
                onClick={() => setRevoke('all')}
              >
                Sign out all
              </Button>
            </div>
            <p className="mt-1 mb-3 text-xs text-neutral-500">Showing up to 100 active sessions.</p>
            {q.data.sessions.length ? (
              <div className="divide-y divide-neutral-200 dark:divide-white/5">
                {q.data.sessions.map((s) => (
                  <div key={s.id} className="py-3 flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <p className="font-mono text-sm">{s.ip || 'Unknown IP'}</p>
                      <p className="break-words text-xs text-neutral-500">{s.userAgent || 'Unknown device'}</p>
                      <p className="text-xs text-neutral-500">{stamp(s.createdAt)}</p>
                    </div>
                    <Button variant="ghost" size="sm" disabled={self || !!busy} onClick={() => setRevoke(s.id)}>
                      Sign out
                    </Button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-neutral-500">No active sessions</p>
            )}
          </Card>
          <Card className="p-4">
            <h3 className="font-semibold">Staff notes</h3>
            <p className="mt-1 mb-4 text-xs text-neutral-500">Private to administrators.</p>
            <ValidatedForm
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                void save(
                  'note',
                  () => api.admin.addUserNote(id, note),
                  () => setNote(''),
                );
              }}
            >
              <Label htmlFor="admin-user-note">New note</Label>
              <ValidatedTextarea
                id="admin-user-note"
                required
                minLength={8}
                maxLength={2000}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                disabled={!!busy}
              />
              <div className="flex justify-end">
                <Button type="submit" variant="secondary" disabled={!!busy} isLoading={busy === 'note'}>
                  Add note
                </Button>
              </div>
            </ValidatedForm>
            <div className="mt-4 space-y-4">
              {q.data.notes.map((n) => (
                <div key={n.id} className="border-t border-neutral-200 pt-3 dark:border-white/5">
                  <p className="mb-1 text-xs text-neutral-500">
                    {n.author || 'Deleted account'} · {stamp(n.createdAt)}
                  </p>
                  <p className="whitespace-pre-wrap break-words text-sm">{n.body}</p>
                </div>
              ))}
            </div>
          </Card>
        </>
      )}
      <ReasonDialog
        open={revoke !== null}
        title={revoke === 'all' ? 'Sign out all sessions' : 'Sign out session'}
        description="The selected sessions will need to sign in again."
        destructive
        onClose={() => setRevoke(null)}
        onConfirm={(r) => api.admin.revokeUserSessions(id, r, revoke === 'all' ? undefined : revoke!)}
        onSuccess={() => {
          void q.refresh();
        }}
      />
    </div>
  );
}
