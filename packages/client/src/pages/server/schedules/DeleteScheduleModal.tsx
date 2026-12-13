import React from 'react';
import { Button } from '@/components/ui/Button';
import Modal, { ModalFooter } from '@/components/ui/Modal';
import type { ScheduleItem } from './types';
type DeleteScheduleModalProps = {
  deleteSchedule: ScheduleItem | null;
  deleting: boolean;
  setDeleteSchedule: React.Dispatch<React.SetStateAction<ScheduleItem | null>>;
  handleDelete: () => void;
};
export function DeleteScheduleModal({
  deleteSchedule,
  deleting,
  setDeleteSchedule,
  handleDelete,
}: DeleteScheduleModalProps) {
  return (
    <Modal
      open={!!deleteSchedule}
      onClose={() => (deleting ? null : setDeleteSchedule(null))}
      title="Delete schedule"
      subtitle="This action is irreversible"
      footer={
        <ModalFooter>
          <Button
            type="button"
            variant="ghost"
            size="md"
            onClick={() => (deleting ? null : setDeleteSchedule(null))}
            data-dialog-cancel="true"
          >
            Cancel
          </Button>
          <Button type="button" size="md" variant="destructive" isLoading={deleting} onClick={handleDelete}>
            Delete
          </Button>
        </ModalFooter>
      }
    >
      <div className="space-y-3">
        <p className="text-sm text-neutral-600 dark:text-neutral-300">
          Are you sure you want to delete <span className="font-semibold">{deleteSchedule?.name}</span>?
        </p>
      </div>
    </Modal>
  );
}
