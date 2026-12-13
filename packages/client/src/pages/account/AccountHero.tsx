import { Badge } from '@/components/ui/Badge';
import { ValidatedTextarea, ValidatedForm, ValidatedInput as Input } from '@/components/ui/ValidatedInput';
import { useCallback, useEffect, useState } from 'react';
import { usernameError } from '@/utils/formValidation';
import { CameraIcon } from '@heroicons/react/24/outline';
import { useApi } from '@/api/client';
import { useAuth } from '@/providers/AuthProvider';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { useAlert } from '@/components/ui/Alert';
import Modal, { ModalFooter } from '@/components/ui/Modal';
import { PlaceholderPattern } from '@/components/ui/PlaceholderPattern';
import { ImageCropModal } from '@/components/ui/ImageCropModal';
export function AccountHero() {
  const { token, user, refreshUser } = useAuth();
  const { notify } = useAlert();
  const getToken = useCallback(() => token, [token]);
  const api = useApi(getToken);
  const [cropKind, setCropKind] = useState<'avatarUrl' | 'bannerUrl' | null>(null);
  const [username, setUsername] = useState(user?.username || '');
  const [bio, setBio] = useState(user?.bio || '');
  const [saving, setSaving] = useState(false);
  const [confirmUsername, setConfirmUsername] = useState(false);
  useEffect(() => {
    setUsername(user?.username || '');
    setBio(user?.bio || '');
  }, [user?.username, user?.bio]);
  async function saveProfile() {
    setConfirmUsername(false);
    setSaving(true);
    try {
      await api.account.update({
        username: username.trim(),
        bio: bio.trim() || null,
      });
      await refreshUser();
      notify({
        type: 'success',
        title: 'Profile updated',
      });
    } catch (err) {
      notify({
        type: 'error',
        title: 'Profile update failed',
        description: (err as Error)?.message || '',
      });
    } finally {
      setSaving(false);
    }
  }
  async function applyCroppedImage(kind: 'avatarUrl' | 'bannerUrl', dataUrl: string) {
    try {
      await api.account.update({
        [kind]: dataUrl,
      });
      await refreshUser();
      notify({
        type: 'success',
        title: kind === 'avatarUrl' ? 'Avatar updated' : 'Banner updated',
      });
    } catch (err) {
      notify({
        type: 'error',
        title: 'Could not update image',
        description: (err as Error)?.message || '',
      });
    }
  }
  const tag = user?.discriminator ? `#${user.discriminator}` : '';
  const usernameLocked = !user?.hasPassword && !!user?.discordId;
  const usernameChanged = username.trim() !== (user?.username || '');
  const changesLeft = user?.usernameChangesRemaining ?? 3;
  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (usernameChanged) {
      if (changesLeft <= 0) {
        notify({
          type: 'error',
          title: 'Username change limit reached',
          description: 'You can only change your username 3 times per month.',
        });
        return;
      }
      setConfirmUsername(true);
      return;
    }
    void saveProfile();
  }
  return (
    <div className="space-y-4">
      <ValidatedForm
        onSubmit={handleSubmit}
        className="overflow-hidden rounded-lg bg-white dark:border-neutral-800 dark:bg-neutral-900"
      >
        <div className="relative h-36 bg-neutral-100 dark:bg-neutral-800 sm:h-44">
          {user?.bannerUrl ? (
            <img src={user.bannerUrl} alt="" className="h-full w-full object-cover" />
          ) : (
            <PlaceholderPattern className="h-full w-full stroke-neutral-300/70 dark:stroke-white/10" />
          )}
          <button
            type="button"
            onClick={() => setCropKind('bannerUrl')}
            className="absolute top-3 right-3 cursor-pointer rounded-md bg-black/55 px-2.5 py-1 text-xs font-medium text-white backdrop-blur-sm hover:bg-black/70"
          >
            Change banner
          </button>
        </div>
        <div className="px-5 pb-5">
          <div className="-mt-10 flex items-end justify-between">
            <button type="button" onClick={() => setCropKind('avatarUrl')} className="relative cursor-pointer">
              <Avatar
                email={user?.email}
                username={user?.username}
                imageUrl={user?.avatarUrl || null}
                size={84}
                className="!rounded-md ring-4 ring-white dark:ring-neutral-900"
              />
              <span className="absolute right-0 bottom-0 grid h-7 w-7 place-items-center rounded-full bg-neutral-900 text-white ring-2 ring-white dark:bg-neutral-100 dark:text-neutral-900 dark:ring-neutral-900">
                <CameraIcon className="h-3.5 w-3.5" />
              </span>
            </button>
            <Button type="submit" size="sm" isLoading={saving}>
              Save profile
            </Button>
          </div>
          <div className="mt-3 flex flex-wrap items-baseline gap-2">
            <h1 className="text-2xl font-semibold text-neutral-900 dark:text-neutral-100">
              {user?.username || 'User'}
            </h1>
            {user?.isPlus && <Badge tone="brand">Plus</Badge>}
            {tag && <span className="text-lg font-medium text-neutral-400">{tag}</span>}
          </div>
          <div className="mt-4 grid gap-4 sm:grid-cols-[minmax(0,16rem)_1fr]">
            <div>
              <label className="text-xs font-medium text-neutral-500" htmlFor="profile-username">
                Username
              </label>
              <Input
                id="profile-username"
                validate={usernameError}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="mt-1"
                minLength={3}
                maxLength={32}
                required
                disabled={usernameLocked}
              />
              <p className="mt-1 text-[11px] text-neutral-400">
                Your public tag stays {tag || 'with your username'}. {changesLeft} of 3 username changes left this
                month.
              </p>
            </div>
            <div>
              <label className="text-xs font-medium text-neutral-500" htmlFor="profile-bio">
                Bio
              </label>
              <ValidatedTextarea
                id="profile-bio"
                value={bio}
                maxLength={160}
                onChange={(e) => setBio(e.target.value)}
                placeholder="Say something short about yourself"
                className="mt-1 min-h-20 w-full resize-none rounded-md border border-neutral-300 bg-transparent px-3 py-2 text-sm text-neutral-900 outline-none focus-visible:border-neutral-400 dark:border-neutral-800 dark:text-neutral-100 dark:focus-visible:border-neutral-500"
              />
            </div>
          </div>
        </div>
      </ValidatedForm>
      <Modal
        open={confirmUsername}
        onClose={() => setConfirmUsername(false)}
        title="Change username?"
        subtitle={`This uses one of your 3 changes this month. ${Math.max(changesLeft - 1, 0)} left after this.`}
        footer={
          <ModalFooter>
            <Button
              type="button"
              variant="ghost"
              onClick={() => setConfirmUsername(false)}
              disabled={saving}
              data-dialog-cancel="true"
            >
              Cancel
            </Button>
            <Button type="button" onClick={() => void saveProfile()} isLoading={saving}>
              Change username
            </Button>
          </ModalFooter>
        }
      >
        <p className="text-sm text-neutral-600 dark:text-neutral-300">
          Your username will become{' '}
          <span className="font-medium text-neutral-900 dark:text-neutral-100">{username.trim()}</span>
          {tag ? <span className="text-neutral-400"> {tag}</span> : null}.
        </p>
      </Modal>

      <ImageCropModal
        open={!!cropKind}
        onClose={() => setCropKind(null)}
        title={cropKind === 'bannerUrl' ? 'Change banner' : 'Change avatar'}
        aspect={cropKind === 'bannerUrl' ? 10 / 3 : 1}
        shape={cropKind === 'bannerUrl' ? 'square' : 'circle'}
        maxWidth={cropKind === 'bannerUrl' ? 1400 : 512}
        quality={cropKind === 'bannerUrl' ? 0.78 : 0.86}
        onConfirm={(dataUrl) => (cropKind ? applyCroppedImage(cropKind, dataUrl) : undefined)}
      />
    </div>
  );
}
