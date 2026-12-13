import { expect, it } from 'vitest';
import { availableResources, validateResources } from './resourceValidation';

const limits = { memoryMb: 6144, diskMb: 10240, cpuPercent: 150 };
const valid = { memoryMb: '6144', diskMb: '10240', cpuPercent: '150' };
it.each(['', '0', '-1', '1.5', 'abc', 'Infinity', '9007199254740992'])(
  'rejects invalid memory input %s',
  (memoryMb) => {
    expect(validateResources({ ...valid, memoryMb }, limits).memoryMb).toBeTruthy();
  },
);
it('accepts the exact limit and flags each over-limit field independently', () => {
  expect(validateResources(valid, limits)).toEqual({});
  expect(validateResources({ memoryMb: '8192', diskMb: '20480', cpuPercent: '151' }, limits)).toEqual({
    memoryMb: 'Enter 6144 MiB or less.',
    diskMb: 'Enter 10240 MiB or less.',
    cpuPercent: 'Enter 150% or less.',
  });
});
it('reclaims the current server allocation without overstating availability on an overdrawn team', () => {
  const resources = {
    package: { memoryMb: 6144, diskMb: 10240, cpuPercent: 150, serverSlots: 2 },
    extra: { memoryMb: 1024, diskMb: 0, cpuPercent: 0, serverSlots: 0 },
    used: { memoryMb: 8192, diskMb: 4096, cpuPercent: 50, servers: 2 },
    remaining: { memoryMb: 0, diskMb: 6144, cpuPercent: 100, serverSlots: 0 },
  };
  expect(availableResources(resources)).toEqual({ memoryMb: 0, diskMb: 6144, cpuPercent: 100 });
  expect(availableResources(resources, { memoryMb: 2048, diskMb: 1024, cpuPercent: 50 })).toEqual({
    memoryMb: 1024,
    diskMb: 7168,
    cpuPercent: 150,
  });
});
it('fails closed for missing limits and explains exhausted capacity without recommending zero', () => {
  expect(validateResources(valid, null).memoryMb).toBeTruthy();
  expect(validateResources(valid, { ...limits, memoryMb: 0 }).memoryMb).toBe(
    'No capacity is available for this resource.',
  );
});
