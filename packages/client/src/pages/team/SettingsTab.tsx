import { HiddenPumpkin } from '@/components/halloween/HiddenPumpkin';
import React from 'react';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import { Card } from '@/components/ui/Card';
import { TrashIcon } from '@heroicons/react/24/outline';
import CopyToClipboard from '@/components/ui/CopyToClipboard';
import Spinner from '@/components/ui/Spinner';
import type { AlertOptions } from '@/components/ui/Alert';

type SettingsTabProps = {
  sftpPassword: string;
  sftpLoading: boolean;
  canManageSettings: boolean;
  isOwner: boolean;
  notify: (options: AlertOptions) => void;
  setResetOpen: (open: boolean) => void;
  setDeleteOpen: (open: boolean) => void;
};

const SettingsTab: React.FC<SettingsTabProps> = ({
  sftpPassword,
  sftpLoading,
  canManageSettings,
  isOwner,
  notify,
  setResetOpen,
  setDeleteOpen,
}) => {
  return (
    <>
      <div>
        <h1 className="text-xl font-semibold text-neutral-900 dark:text-neutral-100">Settings</h1>
        <p className="text-sm text-neutral-600 dark:text-neutral-400">Team-level settings and sensitive actions.</p>
      </div>
      <Card className="border-none">
        <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 p-4 space-y-4">
          <div>
            <div className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">Global SFTP password</div>
            <div className="text-xs text-neutral-600 dark:text-neutral-400">
              Used for SFTP access across servers in this team.
            </div>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <Input
              readOnly
              value={sftpPassword || ''}
              placeholder={sftpLoading ? 'Loading...' : 'Password unavailable'}
            />
            {sftpLoading ? <Spinner size="sm" /> : null}
            {sftpPassword ? (
              <CopyToClipboard
                value={sftpPassword}
                onCopy={() => notify({ type: 'success', description: 'Password copied' })}
                onError={() => notify({ type: 'error', title: 'Copy failed' })}
              />
            ) : null}
            {canManageSettings ? (
              <Button type="button" variant="ghost" size="md" onClick={() => setResetOpen(true)}>
                Rotate
              </Button>
            ) : null}
          </div>
        </div>
      </Card>

      {isOwner ? (
        <Card className="border-none">
          <div className="rounded-lg border border-red-200 dark:border-red-900/50 p-4">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">Danger zone</div>
                <div className="text-xs text-neutral-600 dark:text-neutral-400">Deleting a team is irreversible.</div>
              </div>
              <Button
                variant="destructive"
                size="md"
                onClick={() => setDeleteOpen(true)}
                className="inline-flex items-center gap-1"
              >
                <TrashIcon className="w-4 h-4 mr-2" /> Delete team
              </Button>
            </div>
          </div>
        </Card>
      ) : null}
      <HiddenPumpkin id="cobweb" className="ml-auto mt-2 flex" />
    </>
  );
};

export default SettingsTab;
