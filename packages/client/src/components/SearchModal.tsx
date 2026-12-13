import { Button } from '@/components/ui/Button';
import Modal, { ModalFooter } from '@/components/ui/Modal';
import { ConsoleSearch } from '@/components/search/ConsoleSearch';
export default function SearchModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      className="w-[640px]"
      contentClassName="p-3 sm:p-4"
      footer={
        <ModalFooter>
          <Button type="button" variant="ghost" data-dialog-cancel="true" onClick={onClose}>
            Cancel
          </Button>
        </ModalFooter>
      }
    >
      {open && <ConsoleSearch presentation="dialog" onClose={onClose} />}
    </Modal>
  );
}
