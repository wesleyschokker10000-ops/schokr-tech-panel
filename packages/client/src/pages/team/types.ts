export type TeamTab = 'members' | 'roles' | 'settings' | 'logs';

export type TenantRole = {
  id: string;
  name: string;
  description?: string | null;
  permissions: string[];
  serverIds: string[];
  dashboardSections: string[];
};

export type TeamMember = {
  userId: string;
  role: string;
  roleName?: string;
  customRoleId?: string | null;
  email: string | null;
  username?: string | null;
};

export type RoleFormState = {
  id: string | null;
  name: string;
  description: string;
  permissions: string[];
  serverIds: string[];
  dashboardSections: string[];
};

export type TransferOpenState = {
  open: boolean;
  userId: string | null;
  username?: string | null;
  email?: string | null;
};

export type RoleOption = { value: string; label: string };
