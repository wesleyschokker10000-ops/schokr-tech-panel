import type { TenantResources } from '@/api/types';

export const RESOURCE_KEYS = ['memoryMb', 'diskMb', 'cpuPercent'] as const;
export type ResourceKey = (typeof RESOURCE_KEYS)[number];
export type ResourceValues = Record<ResourceKey, string>;
export type ResourceLimits = Record<ResourceKey, number>;
export type ResourceErrors = Partial<Record<ResourceKey, string>>;

/** Reclaim this server's allocation when editing, using totals before remaining is clamped to zero. */
export function availableResources(resources: TenantResources, current?: ResourceLimits): ResourceLimits {
  return Object.fromEntries(
    RESOURCE_KEYS.map((key) => [
      key,
      Math.max(
        0,
        Math.floor(resources.package[key] + resources.extra[key] - resources.used[key] + (current?.[key] ?? 0)),
      ),
    ]),
  ) as ResourceLimits;
}

export function validateResources(values: ResourceValues, limits: ResourceLimits | null): ResourceErrors {
  const errors: ResourceErrors = {};
  for (const key of RESOURCE_KEYS) {
    const value = Number(values[key]);
    if (limits && limits[key] < 1) errors[key] = 'No capacity is available for this resource.';
    else if (!values[key].trim()) errors[key] = 'Enter an amount';
    else if (!Number.isSafeInteger(value) || value <= 0) errors[key] = 'Enter a whole number greater than 0.';
    else if (!limits || !Number.isFinite(limits[key]))
      errors[key] = 'Could not load available resources. Please try again.';
    else if (value > limits[key])
      errors[key] = key === 'cpuPercent' ? `Enter ${limits[key]}% or less.` : `Enter ${limits[key]} MiB or less.`;
  }
  return errors;
}
