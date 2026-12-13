import React from 'react';
import { useAuth } from '@/providers/AuthProvider';
import { useTenants } from '@/providers/TenantProvider';
import { useApi } from '@/api/client';

export interface TenantAccessState {
  role: string;
  roleName: string;
  customRoleId: string | null;
  permissions: string[];
  serverIds: string[];
  dashboardSections: string[];
}

interface RoleAccessContextValue {
  access: TenantAccessState | null;
  isLoading: boolean;
  can: (permission: string, opts?: { serverId?: string; dashboardSection?: string }) => boolean;
  refreshAccess: () => Promise<void>;
}

const RoleAccessContext = React.createContext<RoleAccessContextValue | undefined>(undefined);

function includesOrWildcard(values: string[] | undefined, value: string | undefined) {
  if (!value) return true;
  const list = values || [];
  return list.includes('*') || list.includes(value);
}

export const RoleAccessProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { token, isAuthenticated } = useAuth();
  const { selectedTenantId } = useTenants();
  const getTokenFn = React.useCallback(() => token, [token]);
  const api = useApi(getTokenFn);
  const [access, setAccess] = React.useState<TenantAccessState | null>(null);
  const [isLoading, setIsLoading] = React.useState(false);

  const refreshAccess = React.useCallback(async () => {
    if (!isAuthenticated || !selectedTenantId) {
      setAccess(null);
      return;
    }
    setIsLoading(true);
    try {
      const res = await api.tenants.access(selectedTenantId);
      setAccess({
        role: res.role,
        roleName: res.roleName,
        customRoleId: res.customRoleId,
        permissions: Array.isArray(res.permissions) ? res.permissions.map(String) : [],
        serverIds: Array.isArray(res.serverIds) ? res.serverIds.map(String) : ['*'],
        dashboardSections: Array.isArray(res.dashboardSections) ? res.dashboardSections.map(String) : ['*'],
      });
    } catch {
      setAccess(null);
    } finally {
      setIsLoading(false);
    }
  }, [isAuthenticated, selectedTenantId, api]);

  React.useEffect(() => {
    void refreshAccess();
  }, [refreshAccess]);

  const can = React.useCallback(
    (permission: string, opts?: { serverId?: string; dashboardSection?: string }) => {
      if (!selectedTenantId) return true;
      if (!access) return false;
      if (access.role === 'owner') return true;
      if (!access.permissions.includes(permission)) return false;
      if (!includesOrWildcard(access.serverIds, opts?.serverId)) return false;
      if (!includesOrWildcard(access.dashboardSections, opts?.dashboardSection)) return false;
      return true;
    },
    [access, selectedTenantId],
  );

  const value = React.useMemo<RoleAccessContextValue>(
    () => ({
      access,
      isLoading,
      can,
      refreshAccess,
    }),
    [access, isLoading, can, refreshAccess],
  );

  return <RoleAccessContext.Provider value={value}>{children}</RoleAccessContext.Provider>;
};

export function useRoleAccess() {
  const ctx = React.useContext(RoleAccessContext);
  if (!ctx) throw new Error('useRoleAccess must be used within RoleAccessProvider');
  return ctx;
}
