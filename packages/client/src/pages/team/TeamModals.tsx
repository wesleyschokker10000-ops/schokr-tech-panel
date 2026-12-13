import { HiddenPumpkin } from '@/components/halloween/HiddenPumpkin';
import { ValidatedForm, ValidatedInput as Input } from '@/components/ui/ValidatedInput';
import React from 'react';
import Button from '@/components/ui/Button';
import Label from '@/components/ui/Label';
import Select from '@/components/ui/Select';
import Modal, { ModalFooter } from '@/components/ui/Modal';
import type { RoleOption, TransferOpenState } from './types';
type InviteMemberModalProps = {
  inviteOpen: boolean;
  setInviteOpen: (open: boolean) => void;
  handleInvite: (e: React.FormEvent) => Promise<void>;
  inviteEmail: string;
  setInviteEmail: (value: string) => void;
  inviteRole: string;
  setInviteRole: (value: string) => void;
  inviteRoleOptions: RoleOption[];
  loading: boolean;
};
export const InviteMemberModal: React.FC<InviteMemberModalProps> = ({
  inviteOpen,
  setInviteOpen,
  handleInvite,
  inviteEmail,
  setInviteEmail,
  inviteRole,
  setInviteRole,
  inviteRoleOptions,
  loading,
}) => {
  return (
    <Modal
      open={inviteOpen}
      onClose={() => setInviteOpen(false)}
      title="Invite member"
      subtitle="Add a teammate by email"
      footer={
        <ModalFooter>
          <Button
            type="button"
            variant="ghost"
            size="md"
            onClick={() => setInviteOpen(false)}
            data-dialog-cancel="true"
          >
            Cancel
          </Button>
          <Button type="submit" size="md" isLoading={loading}>
            Send invite
          </Button>
        </ModalFooter>
      }
      form={<ValidatedForm onSubmit={handleInvite} />}
    >
      <div className="space-y-3">
        <div>
          <Label htmlFor="invite-email">Email</Label>
          <Input
            id="invite-email"
            type="email"
            required
            maxLength={254}
            value={inviteEmail}
            onChange={(e) => setInviteEmail(e.target.value)}
          />
        </div>
        <div>
          <Label htmlFor="invite-role">Role</Label>
          <Select
            id="invite-role"
            value={inviteRole}
            onChange={(value) => setInviteRole(value)}
            options={inviteRoleOptions}
          />
        </div>

        <HiddenPumpkin id="crypt" className="ml-auto mt-2 flex" />
      </div>
    </Modal>
  );
};
type ResetPasswordModalProps = {
  resetOpen: boolean;
  setResetOpen: (open: boolean) => void;
  handleRotatePassword: () => Promise<void>;
  sftpLoading: boolean;
};
export const ResetPasswordModal: React.FC<ResetPasswordModalProps> = ({
  resetOpen,
  setResetOpen,
  handleRotatePassword,
  sftpLoading,
}) => {
  return (
    <Modal
      open={resetOpen}
      onClose={() => setResetOpen(false)}
      title="Reset SFTP password"
      footer={
        <ModalFooter>
          <Button type="button" variant="ghost" size="md" onClick={() => setResetOpen(false)} data-dialog-cancel="true">
            Cancel
          </Button>
          <Button type="button" variant="destructive" size="md" onClick={handleRotatePassword} isLoading={sftpLoading}>
            Reset
          </Button>
        </ModalFooter>
      }
    >
      <div className="space-y-3">
        <p className="text-xs text-neutral-700 dark:text-neutral-300">
          Are you sure you want to rotate the SFTP password for this team?
        </p>
      </div>
    </Modal>
  );
};
type TransferOwnershipModalProps = {
  transferOpen: TransferOpenState;
  setTransferOpen: (state: TransferOpenState) => void;
  handleTransfer: () => Promise<void>;
  loading: boolean;
};
export const TransferOwnershipModal: React.FC<TransferOwnershipModalProps> = ({
  transferOpen,
  setTransferOpen,
  handleTransfer,
  loading,
}) => {
  return (
    <Modal
      open={transferOpen.open}
      onClose={() =>
        setTransferOpen({
          open: false,
          userId: null,
        })
      }
      title="Transfer ownership"
      subtitle="Set a different member as the owner"
      footer={
        <ModalFooter>
          <Button
            type="button"
            variant="ghost"
            size="md"
            onClick={() =>
              setTransferOpen({
                open: false,
                userId: null,
              })
            }
            data-dialog-cancel="true"
          >
            Cancel
          </Button>
          <Button type="button" size="md" onClick={handleTransfer} isLoading={loading}>
            Transfer
          </Button>
        </ModalFooter>
      }
    >
      <div className="space-y-3">
        <p className="text-xs text-neutral-700 dark:text-neutral-300">
          This member will become the owner and you will become a regular member.
        </p>
        <div className="text-sm font-medium text-neutral-900 dark:text-neutral-100 truncate">
          {transferOpen.username || transferOpen.email || '-'}
        </div>
      </div>
    </Modal>
  );
};
type DeleteTeamModalProps = {
  deleteOpen: boolean;
  setDeleteOpen: (open: boolean) => void;
  handleDeleteTeam: () => Promise<void>;
  loading: boolean;
};
export const DeleteTeamModal: React.FC<DeleteTeamModalProps> = ({
  deleteOpen,
  setDeleteOpen,
  handleDeleteTeam,
  loading,
}) => {
  return (
    <Modal
      open={deleteOpen}
      onClose={() => setDeleteOpen(false)}
      title="Delete team"
      subtitle="This action cannot be undone"
      footer={
        <ModalFooter>
          <Button
            type="button"
            variant="ghost"
            size="md"
            onClick={() => setDeleteOpen(false)}
            data-dialog-cancel="true"
          >
            Cancel
          </Button>
          <Button type="button" variant="destructive" size="md" onClick={handleDeleteTeam} isLoading={loading}>
            Delete
          </Button>
        </ModalFooter>
      }
    >
      <div className="space-y-3">
        <p className="text-xs text-neutral-700 dark:text-neutral-300">
          Are you sure you want to delete this team? This cannot be undone.
        </p>
      </div>
    </Modal>
  );
};
