import { useCallback } from 'react';
import type { BonusPumpkinId } from '@heliactyl/types/halloween';
import { useOptionalHalloween } from '@/providers/HalloweenProvider';

export function useBonusRitual(id: BonusPumpkinId) {
  const event = useOptionalHalloween();
  const ritual = event?.ritual;
  return useCallback((action: string) => ritual?.(id, action), [ritual, id]);
}
