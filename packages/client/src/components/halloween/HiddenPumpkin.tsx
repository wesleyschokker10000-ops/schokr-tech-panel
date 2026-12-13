import { useCallback, useEffect, useRef, useState } from 'react';
import type { PumpkinEncounter } from '@/api/domains/halloween';
import { useApi } from '@/api/client';
import { useAuth } from '@/providers/AuthProvider';
import { useOptionalHalloween } from '@/providers/HalloweenProvider';
import { useAlert } from '@/components/ui/Alert';
import { Pumpkin } from './Pumpkin';
import type { CollectiblePumpkinId } from '@heliactyl/types/halloween';
import { cn } from '@/utils/cn';

/** Mount at a deliberate location in a page/dialog, never at viewport coordinates. */
function ConnectedPumpkin({ id, className }: { id: CollectiblePumpkinId; className?: string }) {
  const event = useOptionalHalloween();
  const { token } = useAuth();
  const getToken = useCallback(() => token, [token]);
  const api = useApi(getToken);
  const { notify } = useAlert();
  const button = useRef<HTMLButtonElement>(null);
  const [encounter, setEncounter] = useState<PumpkinEncounter | null>(null);
  const [busy, setBusy] = useState(false);
  const [collectedFor, setCollectedFor] = useState<string | null>(null);
  const bonus = id.startsWith('bonus-');
  const found = bonus ? event?.status?.bonus?.found : event?.status?.found;
  const unlocked = !bonus || event?.status?.bonus?.unlocked.includes(id);
  const available =
    !!token && !!event?.status?.active && !event.disabled && !found?.includes(id) && unlocked && collectedFor !== token;
  useEffect(() => {
    if (!available || !button.current) return;
    let alive = true;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      void api.halloween
        .encounters(id)
        .then((r) => {
          if (alive) setEncounter(r.items[0] ?? null);
        })
        .catch(() => {});
      observer.disconnect();
    });
    observer.observe(button.current);
    return () => {
      alive = false;
      observer.disconnect();
    };
  }, [api, id, available]);
  if (!available) return null;
  async function collect() {
    if (busy || !event) return;
    setBusy(true);
    try {
      // Dialogs can remain open longer than a ticket's lifetime.
      const current =
        encounter && encounter.expires > Date.now() ? encounter : (await api.halloween.encounters(id)).items[0];
      if (!current) throw new Error('This pumpkin has faded. Reload this page and try again.');
      const result = await api.halloween.claim(current);
      setCollectedFor(token);
      notify({
        type: 'success',
        title: result.awardedCents
          ? bonus
            ? 'The bonus hunt is complete'
            : 'The hunt is complete'
          : bonus
            ? 'Bonus pumpkin found'
            : 'Pumpkin found',
        description: result.awardedCents
          ? `${result.awardedCents / 100} credits added to your personal team.${result.rank ? ` You finished #${result.rank}.` : ''}`
          : `${result.found} of ${bonus ? 10 : 20} ${bonus ? 'bonus pumpkins' : 'pumpkins'} collected.`,
        durationMs: result.awardedCents ? 8000 : 2500,
      });
      await event.refresh();
    } catch (error) {
      notify({
        type: 'error',
        title: 'Could not collect pumpkin',
        description: error instanceof Error ? error.message : 'Please try again.',
      });
    } finally {
      setBusy(false);
    }
  }
  return (
    <button
      ref={button}
      type="button"
      aria-label={bonus ? 'Collect hidden bonus pumpkin' : 'Collect hidden pumpkin'}
      disabled={busy}
      onClick={(e) => {
        e.stopPropagation();
        void collect();
      }}
      className={cn(
        'halloween-pumpkin relative inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-brand/35 transition-colors hover:text-brand/80 focus-visible:text-brand focus-visible:outline-2 focus-visible:outline-brand motion-reduce:transition-none',
        className,
      )}
    >
      <Pumpkin className="size-3.5 shrink-0" />
    </button>
  );
}

export function HiddenPumpkin(props: { id: CollectiblePumpkinId; className?: string }) {
  const event = useOptionalHalloween();
  return event ? <ConnectedPumpkin {...props} /> : null;
}
