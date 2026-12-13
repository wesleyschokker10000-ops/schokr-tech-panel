import type { LeaderboardEntry } from '@/api/client';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import Modal, { ModalFooter } from '@/components/ui/Modal';
import { formatCredits } from '@/utils/format';
export function ProfilePeek({
  entry,
  open,
  onClose,
  onOpen,
}: {
  entry: LeaderboardEntry | null;
  open: boolean;
  onClose: () => void;
  onOpen: () => void;
}) {
  if (!entry) return null;
  const name = entry.username || entry.owner;
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={name}
      subtitle={entry.discriminator ? `#${entry.discriminator}` : entry.tenantName}
      footer={
        <ModalFooter>
          <Button type="button" variant="ghost" data-dialog-cancel="true" onClick={onClose}>
            Close
          </Button>
          <Button type="button" onClick={onOpen}>
            View profile
          </Button>
        </ModalFooter>
      }
    >
      <div className="flex items-center gap-3">
        <Avatar username={name} imageUrl={entry.isPrivate ? null : entry.avatarUrl} size={52} className="!rounded-md" />
        <div className="min-w-0">
          <div className="truncate text-sm text-neutral-600 dark:text-neutral-300">{entry.tenantName}</div>
          <div className="mt-0.5 text-sm font-medium text-neutral-900 dark:text-neutral-100">
            {entry.isPrivate ? 'Private account' : `${formatCredits(entry.creditsCents)} on this team`}
          </div>
        </div>
      </div>
    </Modal>
  );
}
