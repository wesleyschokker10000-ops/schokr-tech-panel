import { useEffect, useState } from 'react';
import { Modal, ModalFooter } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Label } from '@/components/ui/Label';
import { ValidatedTextarea } from '@/components/ui/ValidatedInput';
import { useAlert } from '@/components/ui/Alert';
export function ReasonDialog({
  open,
  title,
  description,
  onClose,
  onConfirm,
  onSuccess,
  destructive = false,
}: {
  open: boolean;
  title: string;
  description: string;
  onClose: () => void;
  onConfirm: (reason: string) => Promise<unknown>;
  onSuccess: () => void;
  destructive?: boolean;
}) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const { notify } = useAlert();
  useEffect(() => {
    if (open) setReason('');
  }, [open, title]);
  return (
    <Modal
      zIndex={300}
      open={open}
      onClose={() => {
        if (!busy) onClose();
      }}
      title={title}
      subtitle={description}
      footer={
        <ModalFooter>
          <Button type="button" variant="ghost" disabled={busy} onClick={onClose} data-dialog-cancel="true">
            Cancel
          </Button>
          <Button
            type="submit"
            variant={destructive ? 'destructive' : 'primary'}
            isLoading={busy}
            disabled={reason.trim().length < 8}
          >
            Confirm change
          </Button>
        </ModalFooter>
      }
      form={
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (busy || reason.trim().length < 8) return;
            setBusy(true);
            try {
              await onConfirm(reason.trim());
              notify({
                type: 'success',
                description: 'Change saved and recorded in activity.',
              });
              onSuccess();
              onClose();
            } catch (error) {
              notify({
                type: 'error',
                description: error instanceof Error ? error.message : 'Unable to save changes.',
              });
            } finally {
              setBusy(false);
            }
          }}
        />
      }
    >
      <div className="space-y-4">
        <div>
          <Label htmlFor="admin-action-reason">Reason</Label>
          <ValidatedTextarea
            id="admin-action-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            required
            minLength={8}
            maxLength={512}
            disabled={busy}
            placeholder="Explain why this change is needed"
          />
        </div>
      </div>
    </Modal>
  );
}
