import type { Cron, CronFieldKey } from './types';

export const CRON_TEMPLATE: Cron = { minute: '*', hour: '*', dayOfMonth: '*', month: '*', dayOfWeek: '*' };

export const CRON_FIELD_META: Array<{ key: CronFieldKey; label: string; placeholder: string; hint: string }> = [
  { key: 'minute', label: 'Minute', placeholder: '*', hint: '0-59, ranges, steps' },
  { key: 'hour', label: 'Hour', placeholder: '*', hint: '0-23, ranges, steps' },
  { key: 'dayOfMonth', label: 'Day of month', placeholder: '*', hint: '1-31, ranges, steps' },
  { key: 'month', label: 'Month', placeholder: '*', hint: '1-12, ranges, steps' },
  { key: 'dayOfWeek', label: 'Day of week', placeholder: '*', hint: '0-6, ranges, steps' },
];

export const TASK_ACTION_OPTIONS: Array<{ value: 'command' | 'power'; label: string }> = [
  { value: 'command', label: 'Command' },
  { value: 'power', label: 'Power signal' },
];

export const POWER_SIGNAL_OPTIONS = [
  { value: 'start', label: 'Start server' },
  { value: 'restart', label: 'Restart server' },
  { value: 'stop', label: 'Stop server' },
  { value: 'kill', label: 'Kill server' },
];

export const cronToString = (cron: Cron) =>
  `${cron.minute} ${cron.hour} ${cron.dayOfMonth} ${cron.month} ${cron.dayOfWeek}`;

export const isValidPowerSignal = (value: string) => POWER_SIGNAL_OPTIONS.some((opt) => opt.value === value);

export const powerLabel = (value: string) => POWER_SIGNAL_OPTIONS.find((opt) => opt.value === value)?.label ?? value;

export function formatDate(value: string | null | undefined) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString();
}
