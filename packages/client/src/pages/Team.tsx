import { useSSE } from '@/hooks/useSSE';
import React from 'react';
import { useAuth } from '@/providers/AuthProvider';
import { useTenants } from '@/providers/TenantProvider';
import { useApi } from '@/api/client';
import { useAlert } from '@/components/ui/Alert';
import { useRoleAccess } from '@/providers/RoleAccessProvider';
import { usePathSection } from '@/hooks/usePathSection';
import type { AuditEntry } from '@/api/client';
import type { TeamMember, TeamTab, TenantRole, TransferOpenState } from './team/types';
import MembersTab from './team/MembersTab';
import RolesTab from './team/RolesTab';
import SettingsTab from './team/SettingsTab';
import LogsTab from './team/LogsTab';
import RoleEditorModal from './team/RoleEditorModal';
import { InviteMemberModal, ResetPasswordModal, TransferOwnershipModal, DeleteTeamModal } from './team/TeamModals';
import { ServerPageCrumb } from '@/pages/server/ServerPageCrumb';

const TeamPage: React.FC = () => {
  const { token, user } = useAuth();
  const { selectedTenantId } = useTenants();
  const { notify } = useAlert();
  const { can, refreshAccess } = useRoleAccess();
  const getToken = React.useCallback(() => token, [token]);
  const api = useApi(getToken);

  const { section: tab } = usePathSection<Record<TeamTab, null>>(
    { members: null, roles: null, settings: null, logs: null },
    'members',
  );
  const [membersLoading, setMembersLoading] = React.useState(true);
  const [rolesLoading, setRolesLoading] = React.useState(true);
  const [members, setMembers] = React.useState<TeamMember[]>([]);
  const [servers, setServers] = React.useState<Array<{ id: string; name: string }>>([]);
  const [roles, setRoles] = React.useState<TenantRole[]>([]);
  const [loading, setLoading] = React.useState(false);
  const [inviteOpen, setInviteOpen] = React.useState(false);
  const [inviteEmail, setInviteEmail] = React.useState('');
  const [inviteRole, setInviteRole] = React.useState('user');
  const [transferOpen, setTransferOpen] = React.useState<TransferOpenState>({ open: false, userId: null });
  const [deleteOpen, setDeleteOpen] = React.useState(false);
  const [isOwner, setIsOwner] = React.useState(false);
  const [sftpPassword, setSftpPassword] = React.useState<string>('');
  const [sftpLoading, setSftpLoading] = React.useState(false);
  const [resetOpen, setResetOpen] = React.useState(false);
  const [roleForm, setRoleForm] = React.useState<{
    id: string | null;
    name: string;
    description: string;
    permissions: string[];
    serverIds: string[];
    dashboardSections: string[];
  }>({
    id: null,
    name: '',
    description: '',
    permissions: ['servers:view', 'servers:console', 'team:members:view'],
    serverIds: ['*'],
    dashboardSections: ['*'],
  });
  const [logItems, setLogItems] = React.useState<AuditEntry[]>([]);
  const [logMeta, setLogMeta] = React.useState<{ page: number; pageSize: number; total: number }>({
    page: 1,
    pageSize: 20,
    total: 0,
  });
  const [logLoading, setLogLoading] = React.useState(true);
  const [roleModalOpen, setRoleModalOpen] = React.useState(false);

  const parseArray = React.useCallback((value: unknown): string[] => {
    if (Array.isArray(value)) return value.map(String);
    if (typeof value !== 'string' || !value.trim()) return [];
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
      return [];
    }
  }, []);

  const loadMembers = React.useCallback(async () => {
    if (!selectedTenantId || !can('team:members:view')) return;
    setMembersLoading(true);
    try {
      const r = await api.tenants.members(selectedTenantId);
      const items = r.items || [];
      setMembers(items);
      const me = items.find((m) => m.userId === user?.id);
      setIsOwner(!!me && me.role === 'owner');
    } catch (err) {
      // keep previously loaded members on a failed refresh
      notify({ type: 'error', title: 'Failed to load members', description: (err as Error)?.message || '' });
    } finally {
      setMembersLoading(false);
    }
  }, [api, selectedTenantId, user?.id, can, notify]);

  const loadRoles = React.useCallback(async () => {
    if (!selectedTenantId || !can('team:roles:view')) return;
    setRolesLoading(true);
    try {
      const r = await api.tenants.roles.list(selectedTenantId);
      setRoles(
        (r.items || []).map((item) => ({
          id: item.id,
          name: item.name,
          description: item.description || '',
          permissions: parseArray(item.permissions),
          serverIds: parseArray(item.serverIds),
          dashboardSections: parseArray(item.dashboardSections),
        })),
      );
    } catch (err) {
      // keep previously loaded roles on a failed refresh
      notify({ type: 'error', title: 'Failed to load roles', description: (err as Error)?.message || '' });
    } finally {
      setRolesLoading(false);
    }
  }, [api, selectedTenantId, can, parseArray, notify]);

  const loadServers = React.useCallback(async () => {
    if (!selectedTenantId || !can('servers:view')) return;
    try {
      const r = await api.servers.list(selectedTenantId);
      setServers((r.items || []).map((s) => ({ id: String(s.id), name: String(s.name) })));
    } catch {
      setServers([]);
    }
  }, [api, selectedTenantId, can]);

  const loadPassword = React.useCallback(async () => {
    if (!selectedTenantId || !can('team:settings:view')) return;
    setSftpLoading(true);
    try {
      const r = await api.tenants.passwordGet(selectedTenantId);
      setSftpPassword(r.password || '');
    } catch {
      setSftpPassword('');
    } finally {
      setSftpLoading(false);
    }
  }, [api, selectedTenantId, can]);

  const loadLogs = React.useCallback(
    async (page = 1) => {
      if (!selectedTenantId || !can('team:logs:view')) return;
      setLogLoading(true);
      try {
        const r = await api.tenants.audit(selectedTenantId, page, logMeta.pageSize);
        setLogItems(r.items || []);
        setLogMeta({
          page,
          pageSize: logMeta.pageSize,
          total: Number(r.meta?.total || 0),
        });
      } catch {
        setLogItems([]);
      } finally {
        setLogLoading(false);
      }
    },
    [api, selectedTenantId, can, logMeta.pageSize],
  );

  React.useEffect(() => {
    void loadMembers();
  }, [loadMembers]);
  React.useEffect(() => {
    void loadRoles();
  }, [loadRoles]);
  React.useEffect(() => {
    void loadServers();
  }, [loadServers]);
  React.useEffect(() => {
    void loadPassword();
  }, [loadPassword]);
  React.useEffect(() => {
    if (tab === 'logs') void loadLogs(1);
  }, [tab, loadLogs]);

  useSSE({
    tenantIds: selectedTenantId ? [selectedTenantId] : [],
    onUpdate: (update) => {
      if (
        tab === 'logs' &&
        can('team:logs:view') &&
        update.tenantId === selectedTenantId &&
        (update.type === 'server_updated' || update.type.startsWith('member_'))
      )
        void loadLogs(logMeta.page);
    },
  });

  if (!selectedTenantId) {
    return (
      <div className="space-y-4">
        <h1 className="text-xl font-semibold text-neutral-900 dark:text-neutral-100">Team</h1>
        <p className="text-sm text-neutral-600 dark:text-neutral-400">Select or create a team to manage members.</p>
      </div>
    );
  }

  const canManageMembers = can('team:members:manage');
  const canManageRoles = can('team:roles:manage');
  const canManageSettings = can('team:settings:manage');
  const canViewLogs = can('team:logs:view');
  const roleOptions = [
    ...(isOwner ? [{ value: 'owner', label: 'Owner' }] : []),
    { value: 'user', label: 'Member' },
    ...roles.map((r) => ({ value: `role:${r.id}`, label: r.name })),
  ];
  const totalPages = Math.max(1, Math.ceil((logMeta.total || 0) / logMeta.pageSize));
  const inviteRoleOptions = [
    { value: 'user', label: 'Member' },
    ...roles.map((r) => ({ value: `role:${r.id}`, label: r.name })),
  ];

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteEmail || !selectedTenantId) return;
    setLoading(true);
    try {
      await api.tenants.addMemberByEmail(selectedTenantId, inviteEmail, inviteRole);
      setInviteEmail('');
      setInviteRole('user');
      setInviteOpen(false);
      await loadMembers();
      notify({ type: 'success', title: 'Member invited', description: inviteEmail });
    } catch (err) {
      notify({ type: 'error', title: 'Failed to invite', description: (err as Error)?.message || '' });
    } finally {
      setLoading(false);
    }
  };

  const handleRoleAssign = async (userId: string, role: string) => {
    if (!selectedTenantId) return;
    try {
      await api.tenants.assignMemberRole(selectedTenantId, userId, role);
      await Promise.all([loadMembers(), refreshAccess()]);
      notify({ type: 'success', title: 'Role updated' });
    } catch (e) {
      notify({ type: 'error', title: 'Failed to update role', description: (e as Error)?.message || '' });
    }
  };

  const handleRemove = async (targetUserId: string) => {
    if (!selectedTenantId) return;
    try {
      await api.tenants.removeMember(selectedTenantId, targetUserId);
      await loadMembers();
      notify({ type: 'success', title: 'Member removed' });
    } catch (e) {
      notify({ type: 'error', title: 'Failed to remove', description: (e as Error)?.message || '' });
    }
  };

  const handleTransfer = async () => {
    if (!transferOpen.userId || !selectedTenantId) return;
    setLoading(true);
    try {
      await api.tenants.transfer(selectedTenantId, transferOpen.userId);
      setTransferOpen({ open: false, userId: null });
      await Promise.all([loadMembers(), refreshAccess()]);
      notify({ type: 'success', title: 'Ownership transferred' });
    } catch (e) {
      notify({ type: 'error', title: 'Failed to transfer', description: (e as Error)?.message || '' });
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteTeam = async () => {
    if (!selectedTenantId) return;
    setLoading(true);
    try {
      await api.tenants.delete(selectedTenantId);
      notify({ type: 'success', title: 'Team deleted' });
      setDeleteOpen(false);
    } catch (e) {
      notify({ type: 'error', title: 'Failed to delete team', description: (e as Error)?.message || '' });
    } finally {
      setLoading(false);
    }
  };

  const handleRotatePassword = async () => {
    if (!selectedTenantId) return;
    setSftpLoading(true);
    try {
      await api.tenants.passwordRotate(selectedTenantId);
      await loadPassword();
      setResetOpen(false);
      notify({ type: 'success', title: 'Password reset' });
    } catch (e) {
      notify({ type: 'error', title: 'Failed to reset password', description: (e as Error)?.message || '' });
    } finally {
      setSftpLoading(false);
    }
  };

  const saveRole = async () => {
    if (!selectedTenantId || !roleForm.name.trim()) return;
    try {
      if (roleForm.id) {
        await api.tenants.roles.update(selectedTenantId, roleForm.id, {
          name: roleForm.name,
          description: roleForm.description,
          permissions: roleForm.permissions,
          serverIds: roleForm.serverIds,
          dashboardSections: roleForm.dashboardSections,
        });
        notify({ type: 'success', title: 'Role updated' });
      } else {
        await api.tenants.roles.create(selectedTenantId, {
          name: roleForm.name,
          description: roleForm.description,
          permissions: roleForm.permissions,
          serverIds: roleForm.serverIds,
          dashboardSections: roleForm.dashboardSections,
        });
        notify({ type: 'success', title: 'Role created' });
      }
      setRoleForm({
        id: null,
        name: '',
        description: '',
        permissions: ['servers:view', 'servers:console', 'team:members:view'],
        serverIds: ['*'],
        dashboardSections: ['*'],
      });
      await loadRoles();
      setRoleModalOpen(false);
    } catch (e) {
      notify({ type: 'error', title: 'Failed to save role', description: (e as Error)?.message || '' });
    }
  };

  const deleteRole = async (roleId: string) => {
    if (!selectedTenantId) return;
    try {
      await api.tenants.roles.delete(selectedTenantId, roleId);
      await Promise.all([loadRoles(), loadMembers()]);
      notify({ type: 'success', title: 'Role deleted' });
    } catch (e) {
      notify({ type: 'error', title: 'Failed to delete role', description: (e as Error)?.message || '' });
    }
  };

  const tabLabel =
    tab === 'roles' ? 'Roles' : tab === 'settings' ? 'Settings' : tab === 'logs' ? 'Activity' : 'Team members';

  return (
    <div className="space-y-6">
      <ServerPageCrumb group="Team" section={tabLabel} />
      <div className="space-y-4">
        {tab === 'members' && can('team:members:view') ? (
          <MembersTab
            loading={membersLoading}
            members={members}
            user={user}
            isOwner={isOwner}
            canManageMembers={canManageMembers}
            roleOptions={roleOptions}
            handleRoleAssign={handleRoleAssign}
            handleRemove={handleRemove}
            setInviteOpen={setInviteOpen}
            setTransferOpen={setTransferOpen}
          />
        ) : null}

        {tab === 'roles' && can('team:roles:view') ? (
          <RolesTab
            loading={rolesLoading}
            roles={roles}
            canManageRoles={canManageRoles}
            setRoleForm={setRoleForm}
            setRoleModalOpen={setRoleModalOpen}
            deleteRole={deleteRole}
          />
        ) : null}

        {tab === 'settings' && can('team:settings:view') ? (
          <SettingsTab
            sftpPassword={sftpPassword}
            sftpLoading={sftpLoading}
            canManageSettings={canManageSettings}
            isOwner={isOwner}
            notify={notify}
            setResetOpen={setResetOpen}
            setDeleteOpen={setDeleteOpen}
          />
        ) : null}

        {tab === 'logs' && canViewLogs ? (
          <LogsTab
            logItems={logItems}
            logMeta={logMeta}
            logLoading={logLoading}
            totalPages={totalPages}
            loadLogs={loadLogs}
          />
        ) : null}
      </div>

      <RoleEditorModal
        roleModalOpen={roleModalOpen}
        setRoleModalOpen={setRoleModalOpen}
        roleForm={roleForm}
        setRoleForm={setRoleForm}
        servers={servers}
        saveRole={saveRole}
      />

      <InviteMemberModal
        inviteOpen={inviteOpen}
        setInviteOpen={setInviteOpen}
        handleInvite={handleInvite}
        inviteEmail={inviteEmail}
        setInviteEmail={setInviteEmail}
        inviteRole={inviteRole}
        setInviteRole={setInviteRole}
        inviteRoleOptions={inviteRoleOptions}
        loading={loading}
      />

      <ResetPasswordModal
        resetOpen={resetOpen}
        setResetOpen={setResetOpen}
        handleRotatePassword={handleRotatePassword}
        sftpLoading={sftpLoading}
      />

      <TransferOwnershipModal
        transferOpen={transferOpen}
        setTransferOpen={setTransferOpen}
        handleTransfer={handleTransfer}
        loading={loading}
      />

      <DeleteTeamModal
        deleteOpen={deleteOpen}
        setDeleteOpen={setDeleteOpen}
        handleDeleteTeam={handleDeleteTeam}
        loading={loading}
      />
    </div>
  );
};

export default TeamPage;
