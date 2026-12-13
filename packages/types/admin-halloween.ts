export interface AdminHalloweenParticipant {
  id: string;
  username: string | null;
  email: string | null;
  deleted: boolean;
  restricted: boolean;
  discordId: string;
  mainFound: number;
  mainCompletedAt: string | null;
  rank: number | null;
  bonusFound: number;
  bonusUnlocked: number;
  bonusCompletedAt: string | null;
  awardedCents: number;
  lastActivityAt: string | null;
}
export interface AdminHalloweenOverview {
  active: boolean;
  startsAt: string;
  endsAt: string;
  summary: {
    participants: number;
    mainCompleted: number;
    bonusCompleted: number;
    mainCollected: number;
    bonusCollected: number;
    awardedCents: number;
  };
  items: AdminHalloweenParticipant[];
  page: number;
  total: number;
}
export interface AdminHalloweenDetail {
  userId: string;
  main: Array<{ id: string; collectedAt: string | null }>;
  bonus: Array<{ id: string; name: string; unlockedAt: string | null; collectedAt: string | null }>;
  rewards: Array<{ type: string; amountCents: number; createdAt: string; teamName: string | null }>;
}
