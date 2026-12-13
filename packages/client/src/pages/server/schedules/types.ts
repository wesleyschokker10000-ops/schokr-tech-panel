export type Cron = { minute: string; hour: string; dayOfMonth: string; month: string; dayOfWeek: string };
export type ScheduleTask = {
  id: number;
  sequenceId: number;
  action: string;
  payload: string;
  timeOffset: number;
  isQueued: boolean;
  createdAt: string;
  updatedAt: string;
};
export type ScheduleItem = {
  id: number;
  name: string;
  cron: Cron;
  isActive: boolean;
  isProcessing: boolean;
  lastRunAt: string | null;
  nextRunAt: string | null;
  createdAt: string;
  updatedAt: string;
  tasks: ScheduleTask[];
};

export type CronFieldKey = keyof Cron;
