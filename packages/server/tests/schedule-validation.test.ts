import { expect, test } from 'bun:test';
import { createScheduleSchema, updateScheduleSchema } from '../lib/servers/schemas';

test('schedule create accepts the wildcard and range steps advertised in the dashboard', () => {
  const base = {
    name: 'Every five minutes',
    minute: '*/5',
    hour: '0-23/2',
    dayOfMonth: '*',
    month: '*',
    dayOfWeek: '0,2,4',
  };
  expect(createScheduleSchema.safeParse(base).success).toBe(true);
  expect(updateScheduleSchema.safeParse(base).success).toBe(true);
  for (const minute of ['every', '*/0', '*/*', '1,,2', '5/'])
    expect(createScheduleSchema.safeParse({ ...base, minute }).success).toBe(false);
});
