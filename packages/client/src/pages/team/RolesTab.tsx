import { LoadingList } from '@/components/ui/Skeleton';
import { EmptyState } from '@/components/ui/EmptyState';
import React from 'react';
import Button from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { PlusIcon } from '@heroicons/react/24/outline';
import type { TenantRole, RoleFormState } from './types';

type RolesTabProps = {
  loading: boolean;
  roles: TenantRole[];
  canManageRoles: boolean;
  setRoleForm: React.Dispatch<React.SetStateAction<RoleFormState>>;
  setRoleModalOpen: (open: boolean) => void;
  deleteRole: (roleId: string) => Promise<void>;
};

const RolesTab: React.FC<RolesTabProps> = ({
  loading,
  roles,
  canManageRoles,
  setRoleForm,
  setRoleModalOpen,
  deleteRole,
}) => {
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-semibold text-neutral-900 dark:text-neutral-100">Roles</h1>
          <p className="text-sm text-neutral-600 dark:text-neutral-400">Create and manage custom access roles.</p>
        </div>
        {canManageRoles ? (
          <Button
            size="md"
            onClick={() => {
              setRoleForm({
                id: null,
                name: '',
                description: '',
                permissions: ['servers:view', 'servers:console', 'team:members:view'],
                serverIds: ['*'],
                dashboardSections: ['*'],
              });
              setRoleModalOpen(true);
            }}
          >
            <PlusIcon className="w-4 h-4 mr-2" />
            Create role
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
                    Role
                  </th>
                  <th className="pl-3 pr-6 py-2 text-left text-xs font-medium text-neutral-500 dark:text-neutral-400 tracking-tight">
                    Scope
                  </th>
                  <th className="px-6 py-2 text-right text-xs font-medium text-neutral-500 dark:text-neutral-400 tracking-tight">
                    Actions
                  </th>
                </tr>
              </thead>
            </table>
          </div>
          <div className="overflow-hidden mt-0.5 rounded-md border border-neutral-200 dark:border-neutral-800 dark:bg-neutral-900">
            {loading && !roles.length ? (
              <LoadingList label="Loading roles…" />
            ) : roles.length === 0 ? (
              <EmptyState embedded title="No custom roles yet" />
            ) : (
              <table className="min-w-full">
                <colgroup>
                  <col style={{ width: '45%' }} />
                  <col style={{ width: '30%' }} />
                  <col style={{ width: '25%' }} />
                </colgroup>
                <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800 bg-white dark:bg-neutral-900/40">
                  {roles.map((role) => (
                    <tr key={role.id}>
                      <td className="px-6 py-4">
                        <div className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">{role.name}</div>
                        <div className="text-xs text-neutral-500">
                          {role.description || `${role.permissions.length} permissions`}
                        </div>
                      </td>
                      <td className="pl-3 pr-6 py-4">
                        <div className="text-sm text-neutral-700 dark:text-neutral-300">
                          {role.serverIds.includes('*') ? 'All servers' : `${role.serverIds.length} scoped servers`}
                        </div>
                      </td>
                      <td className="px-6 py-4 text-right">
                        {canManageRoles ? (
                          <div className="inline-flex gap-2">
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => {
                                setRoleForm({
                                  id: role.id,
                                  name: role.name,
                                  description: role.description || '',
                                  permissions: role.permissions,
                                  serverIds: role.serverIds.length ? role.serverIds : ['*'],
                                  dashboardSections: role.dashboardSections.length ? role.dashboardSections : ['*'],
                                });
                                setRoleModalOpen(true);
                              }}
                            >
                              Edit
                            </Button>
                            <Button size="sm" variant="destructive" onClick={() => deleteRole(role.id)}>
                              Delete
                            </Button>
                          </div>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </Card>
    </>
  );
};

export default RolesTab;
