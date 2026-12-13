export type Pocket = {
  id: string;
  tenantId: string;
  name: string;
  color: string;
  icon: string;
  type: 'regular' | 'savings' | 'staking';
  balanceCents: number;
  interestRatePerDay: number;
  stakingDurationDays: number | null;
  lockedUntil: string | null;
  lastInterestAt: string | null;
  createdAt: string;
  updatedAt: string;
};
