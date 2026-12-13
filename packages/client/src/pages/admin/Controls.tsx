import { useCallback, useState } from 'react';
import { useApi } from '@/api/client';
import { useAuth } from '@/providers/AuthProvider';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Select';
import { Label } from '@/components/ui/Label';
import { Switch } from '@/components/ui/Switch';
import { Badge } from '@/components/ui/Badge';
import { ValidatedInput, ValidatedTextarea, ValidatedForm } from '@/components/ui/ValidatedInput';
import { useAlert } from '@/components/ui/Alert';
import type { Controls as ControlsData } from '@/api/domains/adminOperations';
import { Header, LoadState, stamp, useAdminData } from './shared';
const features = [
  ['registrations', 'Registrations', 'Pause new accounts while existing users can still sign in.'],
  ['serverCreation', 'Server creation', 'Pause creation globally or in a specific location.'],
  ['serverTransfers', 'Server transfers', 'Pause new transfers to or from a location. Cancellation stays available.'],
  ['afk', 'AFK earnings', 'Pause earnings and end active AFK sessions.'],
  ['dailyRewards', 'Daily rewards', 'Pause new claims without removing previously earned credits.'],
  ['referrals', 'Referral rewards', 'Pause payouts while keeping referral attribution.'],
  ['walletTransfers', 'Wallet transfers', 'Pause credit transfers between teams.'],
  ['storePurchases', 'Resource purchases', 'Pause new purchases from the resource store.'],
  ['creditPurchases', 'Credit purchases', 'Pause new checkouts. Existing paid orders can still be fulfilled.'],
] as const;
export function Controls() {
  const { token } = useAuth();
  const api = useApi(useCallback(() => token, [token]));
  const q = useAdminData('controls', () => api.admin.controls());
  const [scope, setScope] = useState('global');
  return (
    <div className="space-y-6">
      <Header
        title="Feature controls"
        description="Pause specific operations without taking the console offline."
        loading={q.loading}
        onRefresh={q.refresh}
      />
      <LoadState loading={!q.data && q.loading} error={q.error} retry={q.refresh} />
      {q.data && (
        <>
          <div className="max-w-sm">
            <Label htmlFor="admin-control-scope">Scope</Label>
            <Select
              id="admin-control-scope"
              value={scope}
              onChange={setScope}
              options={[
                { value: 'global', label: 'Global' },
                ...q.data.locations.map((l) => ({ value: String(l.id), label: l.name })),
              ]}
            />
          </div>
          {scope !== 'global' && (
            <p className="text-sm text-neutral-500">
              Location controls apply to server creation and transfers. Global pauses always take precedence.
            </p>
          )}
          <div className="grid gap-4 xl:grid-cols-2">
            {features
              .filter(([id]) => scope === 'global' || ['serverCreation', 'serverTransfers'].includes(id))
              .map(([id, label, description]) => (
                <ControlCard
                  key={`${id}-${scope}-${q.data!.items.find((r) => r.feature === id && r.scope === scope)?.revision || ''}`}
                  feature={id}
                  label={label}
                  description={description}
                  scope={scope}
                  data={q.data!}
                  changed={q.refresh}
                />
              ))}
          </div>
        </>
      )}
    </div>
  );
}
function ControlCard({
  feature,
  label,
  description,
  scope,
  data,
  changed,
}: {
  feature: string;
  label: string;
  description: string;
  scope: string;
  data: ControlsData;
  changed: () => void;
}) {
  const { token } = useAuth();
  const api = useApi(useCallback(() => token, [token]));
  const { notify } = useAlert();
  const current = data.items.find((r) => r.feature === feature && r.scope === scope);
  const globalPause =
    scope !== 'global' && data.items.some((r) => r.feature === feature && r.scope === 'global' && r.paused);
  const [paused, setPaused] = useState(!!current?.paused);
  const [message, setMessage] = useState(current?.message || '');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Card className="p-5">
      <ValidatedForm
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          setBusy(true);
          try {
            await api.admin.saveControl({
              feature,
              scope,
              paused,
              message,
              reason,
              revision: current?.revision ?? null,
            });
            notify({ type: 'success', description: 'Feature control saved and recorded in activity.' });
            changed();
            setReason('');
          } catch (error) {
            notify({ type: 'error', description: error instanceof Error ? error.message : 'Unable to save changes.' });
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-semibold">{label}</h2>
          <Badge tone={globalPause || current?.paused ? 'warning' : 'neutral'}>
            {globalPause ? 'Paused globally' : current?.paused ? 'Paused' : 'Available'}
          </Badge>
        </div>
        <p className="text-sm text-neutral-500">{description}</p>
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm">Pause this feature</span>
          <Switch label={`Pause ${label}`} checked={paused} onChange={setPaused} disabled={busy} />
        </div>
        {paused && (
          <div>
            <Label htmlFor={`control-message-${feature}`}>Message shown to users</Label>
            <ValidatedInput
              id={`control-message-${feature}`}
              required
              minLength={8}
              maxLength={240}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              disabled={busy}
            />
          </div>
        )}
        <div>
          <Label htmlFor={`control-reason-${feature}`}>Reason</Label>
          <ValidatedTextarea
            id={`control-reason-${feature}`}
            required
            minLength={8}
            maxLength={512}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            disabled={busy}
          />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-neutral-500">{current ? stamp(current.updatedAt) : 'No override saved'}</p>
          <Button type="submit" size="sm" disabled={busy || reason.trim().length < 8} isLoading={busy}>
            Save control
          </Button>
        </div>
      </ValidatedForm>
    </Card>
  );
}
