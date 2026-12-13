import { useState } from 'react';
import { useApi } from '@/api/client';
import { useAuth } from '@/providers/AuthProvider';
import { useApp } from '@/providers/AppProvider';
import { useAlert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import Modal, { ModalFooter } from '@/components/ui/Modal';
export function DiscordRequiredDialog() {
  const { config } = useApp();
  const { token, user, isLoading, logout } = useAuth();
  const { notify } = useAlert();
  const api = useApi(() => token);
  const [linking, setLinking] = useState(false);
  if (isLoading || !config.discordOAuthEnabled || !user || user.discordId || user.isAdmin) return null;
  async function linkDiscord() {
    setLinking(true);
    try {
      const { url } = await api.auth.discordLink();
      window.location.href = url;
    } catch (err) {
      notify({
        type: 'error',
        title: 'Link failed',
        description: (err as Error)?.message || '',
      });
      setLinking(false);
    }
  }
  return (
    <Modal
      open
      closable={false}
      onClose={() => {}}
      zIndex={100}
      title="Link your Discord account"
      subtitle="Daily rewards, transfers, and the store stay off until Discord is linked."
      footer={
        <ModalFooter>
          <Button type="button" variant="ghost" onClick={() => void logout()}>
            Sign out
          </Button>
          <Button type="button" onClick={() => void linkDiscord()} isLoading={linking}>
            Link Discord
          </Button>
        </ModalFooter>
      }
    ></Modal>
  );
}
