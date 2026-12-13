import { ValidatedForm, ValidatedInput as Input } from '@/components/ui/ValidatedInput';
import { handleError } from '@/utils/formValidation';
import React from 'react';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Label } from '@/components/ui/Label';
import { TabsContent } from '@/components/ui/Tabs';
import { PaymentsToggle } from './PaymentsToggle';

export function SettingsTab({
  saveSettings,
  handle,
  setHandle,
  paymentsEnabled,
  setPaymentsEnabled,
}: {
  saveSettings: (e: React.FormEvent) => Promise<void>;
  handle: string | null;
  setHandle: React.Dispatch<React.SetStateAction<string | null>>;
  paymentsEnabled: boolean;
  setPaymentsEnabled: React.Dispatch<React.SetStateAction<boolean>>;
}) {
  return (
    <TabsContent value="settings" className="mt-0">
      <div className="max-w-2xl">
        <Card>
          <CardHeader>
            <CardTitle className="text-lg font-semibold">Settings</CardTitle>
          </CardHeader>
          <CardContent>
            <ValidatedForm onSubmit={saveSettings} className="space-y-6">
              <div className="space-y-2">
                <Label htmlFor="wallet-handle" className="text-sm font-semibold text-neutral-700 dark:text-neutral-300">
                  Handle
                </Label>
                <Input
                  id="wallet-handle"
                  validate={handleError}
                  placeholder="@yourhandle"
                  value={handle ? '@' + handle : ''}
                  onChange={(e) => {
                    const v = e.target.value.trim().replace(/^@/, '').toLowerCase();
                    setHandle(v.length ? v : null);
                  }}
                />
                <p className="text-xs text-neutral-500 dark:text-neutral-400">
                  Choose a unique handle (3–20 chars, a-z, 0-9, dot, underscore).
                </p>
              </div>
              <div className="flex items-center justify-between">
                <div>
                  <Label className="text-sm font-semibold text-neutral-700 dark:text-neutral-300">
                    Enable payments
                  </Label>
                  <p className="text-xs text-neutral-500 dark:text-neutral-400">
                    Allow transfers to and from this tenant.
                  </p>
                </div>
                <PaymentsToggle checked={paymentsEnabled} onChange={(v) => setPaymentsEnabled(v)} disabled={!handle} />
              </div>
              <div className="flex justify-end">
                <Button type="submit" size="md">
                  Save settings
                </Button>
              </div>
            </ValidatedForm>
          </CardContent>
        </Card>
      </div>
    </TabsContent>
  );
}
