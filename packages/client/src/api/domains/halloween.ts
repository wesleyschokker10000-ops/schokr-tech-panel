import type { ApiRequest } from '../transport';
import type { HalloweenStatus, HalloweenRoundsStatus, HalloweenRoundId } from '@heliactyl/types/halloween';
export interface PumpkinEncounter {
  id: string;
  expires: number;
  ticket: string;
}
export function createHalloweenApi(request: ApiRequest) {
  return {
    rounds: () => request<HalloweenRoundsStatus>('api/user/halloween2026/rounds'),
    submitRound: (id: HalloweenRoundId, stage: number, answer: string) =>
      request<{ correct: boolean; completed: boolean; stage: number; rank?: number | null; awardedCents: number }>(
        `api/user/halloween2026/rounds/${id}/answer`,
        { method: 'POST', body: JSON.stringify({ stage, answer }) },
      ),
    action: (id: string, action: string) =>
      request<{ unlocked: boolean }>('api/user/halloween2026/bonus/actions', {
        method: 'POST',
        body: JSON.stringify({ id, action }),
      }),
    status: () => request<HalloweenStatus>('api/user/halloween2026'),
    encounters: (spot: string) =>
      request<{ items: PumpkinEncounter[] }>('api/user/halloween2026/encounters', {
        method: 'POST',
        body: JSON.stringify({ spot }),
      }),
    claim: (encounter: PumpkinEncounter) =>
      request<{ found: number; completed: boolean; awardedCents: number; rank?: number; collection?: 'bonus' }>(
        'api/user/halloween2026/claim',
        { method: 'POST', body: JSON.stringify(encounter) },
      ),
  };
}
