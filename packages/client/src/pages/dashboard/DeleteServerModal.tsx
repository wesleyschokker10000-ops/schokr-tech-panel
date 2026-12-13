import { Modal, ModalFooter } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import type { DashboardServer } from './types';
export function DeleteServerModal({
  showDeleteModal,
  setShowDeleteModal,
  serverToDelete,
  deleting,
  handleDeleteConfirm,
}: {
  showDeleteModal: boolean;
  setShowDeleteModal: (open: boolean) => void;
  serverToDelete: DashboardServer | null;
  deleting: boolean;
  handleDeleteConfirm: () => Promise<void>;
}) {
  return (
    <Modal
      open={showDeleteModal}
      onClose={() => setShowDeleteModal(false)}
      title="Delete Server"
      subtitle="This action is irreversible"
      footer={
        <ModalFooter>
          <Button
            type="button"
            variant="ghost"
            onClick={() => setShowDeleteModal(false)}
            disabled={deleting}
            className="border-0"
            data-dialog-cancel="true"
          >
            Cancel
          </Button>
          <Button
            onClick={handleDeleteConfirm}
            isLoading={deleting}
            className="bg-red-600 hover:bg-red-700 text-white border-none outline-none"
          >
            Delete server
          </Button>
        </ModalFooter>
      }
    >
      <div className="space-y-4">
        <p className="text-sm text-neutral-600 dark:text-neutral-400">
          Are you sure you want to delete <strong>{serverToDelete?.name}</strong>? This action cannot be undone.
        </p>
      </div>
    </Modal>
  );
}
