import { LoadingList } from '@/components/ui/Skeleton';
import { EmptyState } from '@/components/ui/EmptyState';
import React from 'react';
import Button from '@/components/ui/Button';
import Select from '@/components/ui/Select';
import { Card } from '@/components/ui/Card';
import { PlusIcon } from '@heroicons/react/24/outline';
import type { TeamMember, RoleOption, TransferOpenState } from './types';

type MembersTabProps = {
  loading: boolean;
  members: TeamMember[];
  user: { id: string } | null;
  isOwner: boolean;
  canManageMembers: boolean;
  roleOptions: RoleOption[];
  handleRoleAssign: (userId: string, role: string) => Promise<void>;
  handleRemove: (targetUserId: string) => Promise<void>;
  setInviteOpen: (open: boolean) => void;
  setTransferOpen: (state: TransferOpenState) => void;
};

const MembersTab: React.FC<MembersTabProps> = ({
  loading,
  members,
  user,
  isOwner,
  canManageMembers,
  roleOptions,
  handleRoleAssign,
  handleRemove,
  setInviteOpen,
  setTransferOpen,
}) => {
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-semibold text-neutral-900 dark:text-neutral-100">Team members</h1>
          <p className="text-sm text-neutral-600 dark:text-neutral-400">
            Manage member access and roles for this team.
          </p>
        </div>
        {canManageMembers ? (
          <Button size="md" onClick={() => setInviteOpen(true)} className="inline-flex items-center gap-1">
            <PlusIcon className="w-4 h-4 mr-2" /> Invite member
          </Button>
        ) : null}
      </div>
      <Card className="border-none">
        <div className="relative isolate overflow-hidden rounded-lg border border-neutral-200 bg-neutral-100 p-0.5 dark:border-neutral-800 dark:bg-neutral-900/40">
          <div className="overflow-hidden">
            <table className="min-w-full">
              <colgroup>
                <col style={{ width: '45%' }} />
                <col style={{ width: '30%' }} />
                <col style={{ width: '25%' }} />
              </colgroup>
              <thead className="bg-neutral-100 dark:bg-transparent">
                <tr>
                  <th className="px-6 py-2 text-left text-xs font-medium text-neutral-500 dark:text-neutral-400 tracking-tight">
                    Member
                  </th>
                  <th className="pl-3 pr-6 py-2 text-left text-xs font-medium text-neutral-500 dark:text-neutral-400 tracking-tight">
                    Role
                  </th>
                  <th className="px-6 py-2 text-right text-xs font-medium text-neutral-500 dark:text-neutral-400 tracking-tight">
                    Actions
                  </th>
                </tr>
              </thead>
            </table>
          </div>
          <div className="overflow-hidden mt-0.5 rounded-md border border-neutral-200 dark:border-neutral-800 dark:bg-neutral-900">
            {loading && !members.length ? (
              <LoadingList label="Loading members…" />
            ) : members.length === 0 ? (
              <EmptyState embedded title="No members yet" />
            ) : (
              <table className="min-w-full">
                <colgroup>
                  <col style={{ width: '45%' }} />
                  <col style={{ width: '30%' }} />
                  <col style={{ width: '25%' }} />
                </colgroup>
                <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800 bg-white dark:bg-neutral-900/40">
                  {members.map((m) => {
                    const owner = m.role === 'owner';
                    const self = !!(user?.id && m.userId === user.id);
                    return (
                      <tr key={m.userId}>
                        <td className="px-6 py-4">
                          <div className="text-sm font-medium text-neutral-900 dark:text-neutral-100">
                            {m.username || m.email}
                          </div>
                          <div className="text-xs text-neutral-500">{m.email}</div>
                        </td>
                        <td className="pl-3 pr-6 py-4">
                          {canManageMembers && !owner ? (
                            <Select
                              value={m.role}
                              onChange={(value) => handleRoleAssign(m.userId, value)}
                              options={roleOptions}
                            />
                          ) : (
                            <span className="text-sm text-neutral-700 dark:text-neutral-300">
                              {m.roleName || (owner ? 'Owner' : 'Member')}
                            </span>
                          )}
                        </td>
                        <td className="px-6 py-4 text-right">
                          <div className="inline-flex items-center gap-3">
                            {!owner && isOwner && !self ? (
                              <button
                                onClick={() =>
                                  setTransferOpen({
                                    open: true,
                                    userId: m.userId,
                                    username: m.username,
                                    email: m.email,
                                  })
                                }
                                className="text-xs font-medium text-white hover:text-white"
                              >
                                Transfer ownership
                              </button>
                            ) : null}
                            {canManageMembers ? (
                              <button
                                onClick={() => handleRemove(m.userId)}
                                className={`text-xs font-medium ${owner || self ? 'text-neutral-400 cursor-not-allowed' : 'text-red-600 hover:text-red-700'}`}
                                disabled={owner || self}
                              >
                                Remove
                              </button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </Card>
    </>
  );
};

export default MembersTab;
