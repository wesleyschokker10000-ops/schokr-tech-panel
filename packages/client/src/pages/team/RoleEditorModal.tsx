import { ValidatedForm, ValidatedInput as Input } from '@/components/ui/ValidatedInput';
import React from 'react';
import Button from '@/components/ui/Button';
import Label from '@/components/ui/Label';
import Checkbox from '@/components/ui/Checkbox';
import Modal, { ModalFooter } from '@/components/ui/Modal';
import { permissionGroups } from './permissionGroups';
import type { RoleFormState } from './types';
type RoleEditorModalProps = {
  roleModalOpen: boolean;
  setRoleModalOpen: (open: boolean) => void;
  roleForm: RoleFormState;
  setRoleForm: React.Dispatch<React.SetStateAction<RoleFormState>>;
  servers: Array<{
    id: string;
    name: string;
  }>;
  saveRole: () => Promise<void>;
};
const RoleEditorModal: React.FC<RoleEditorModalProps> = ({
  roleModalOpen,
  setRoleModalOpen,
  roleForm,
  setRoleForm,
  servers,
  saveRole,
}) => {
  const [saving, setSaving] = React.useState(false);
  return (
    <Modal
      open={roleModalOpen}
      onClose={() => setRoleModalOpen(false)}
      title={roleForm.id ? 'Edit role' : 'Create role'}
      subtitle="Configure feature permissions and scoped server access"
      footer={
        <ModalFooter>
          <Button type="button" variant="ghost" onClick={() => setRoleModalOpen(false)} data-dialog-cancel="true">
            Cancel
          </Button>
          <Button type="submit" isLoading={saving} disabled={saving}>
            {roleForm.id ? 'Save role' : 'Create role'}
          </Button>
        </ModalFooter>
      }
      form={
        <ValidatedForm
          onSubmit={async (event) => {
            event.preventDefault();
            if (saving) return;
            setSaving(true);
            try {
              await saveRole();
            } finally {
              setSaving(false);
            }
          }}
        />
      }
    >
      <div className="space-y-4">
        <div className="grid gap-3 md:grid-cols-2">
          <div>
            <Label htmlFor="role-name">Role name</Label>
            <Input
              id="role-name"
              required
              maxLength={64}
              value={roleForm.name}
              onChange={(e) =>
                setRoleForm((p) => ({
                  ...p,
                  name: e.target.value,
                }))
              }
              placeholder="Ops team"
            />
          </div>
          <div>
            <Label htmlFor="role-description">Description</Label>
            <Input
              id="role-description"
              maxLength={200}
              value={roleForm.description}
              onChange={(e) =>
                setRoleForm((p) => ({
                  ...p,
                  description: e.target.value,
                }))
              }
              placeholder="What this role can do"
            />
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 p-4">
            <div className="mb-2 text-xs font-semibold tracking-tight text-neutral-500">Server scope</div>
            <label className="mb-2 flex items-center gap-2 text-sm">
              <Checkbox
                checked={roleForm.serverIds.includes('*')}
                onChange={(checked) =>
                  setRoleForm((p) => ({
                    ...p,
                    serverIds: checked ? ['*'] : [],
                  }))
                }
              />
              All servers
            </label>
            {!roleForm.serverIds.includes('*') ? (
              <div className="max-h-32 overflow-auto space-y-1">
                {servers.map((server) => (
                  <label key={server.id} className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={roleForm.serverIds.includes(server.id)}
                      onChange={(checked) =>
                        setRoleForm((p) => ({
                          ...p,
                          serverIds: checked
                            ? [...p.serverIds, server.id]
                            : p.serverIds.filter((id) => id !== server.id),
                        }))
                      }
                    />
                    {server.name}
                  </label>
                ))}
              </div>
            ) : null}
          </div>
          <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 p-4">
            <div className="mb-2 text-xs font-semibold tracking-tight text-neutral-500">Dashboard sections</div>
            <label className="mb-2 flex items-center gap-2 text-sm">
              <Checkbox
                checked={roleForm.dashboardSections.includes('*')}
                onChange={(checked) =>
                  setRoleForm((p) => ({
                    ...p,
                    dashboardSections: checked ? ['*'] : ['servers'],
                  }))
                }
              />
              All sections
            </label>
            {!roleForm.dashboardSections.includes('*') ? (
              <div className="space-y-1">
                {['servers', 'activity'].map((section) => (
                  <label key={section} className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={roleForm.dashboardSections.includes(section)}
                      onChange={(checked) =>
                        setRoleForm((p) => ({
                          ...p,
                          dashboardSections: checked
                            ? [...p.dashboardSections, section]
                            : p.dashboardSections.filter((s) => s !== section),
                        }))
                      }
                    />
                    {section}
                  </label>
                ))}
              </div>
            ) : null}
          </div>
        </div>

        <div className="space-y-3 max-h-56 overflow-auto pr-1">
          {permissionGroups.map((group) => (
            <div key={group.title} className="rounded-lg border border-neutral-200 dark:border-neutral-800 p-4">
              <div className="mb-2 text-xs font-semibold tracking-tight text-neutral-500">{group.title}</div>
              <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                {group.items.map((perm) => (
                  <label key={perm.key} className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={roleForm.permissions.includes(perm.key)}
                      onChange={(checked) =>
                        setRoleForm((p) => ({
                          ...p,
                          permissions: checked
                            ? [...p.permissions, perm.key]
                            : p.permissions.filter((x) => x !== perm.key),
                        }))
                      }
                    />
                    {perm.label}
                  </label>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </Modal>
  );
};
export default RoleEditorModal;
