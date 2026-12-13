import { Input } from '@/components/ui/Input';
import { Label } from '@/components/ui/Label';
import { RESOURCE_KEYS, validateResources, type ResourceValues, type ResourceLimits } from '@/utils/resourceValidation';

const labels = { memoryMb: 'Memory (MiB)', diskMb: 'Disk (MiB)', cpuPercent: 'CPU (%)' };
export function ResourceFields({
  values,
  onChange,
  limits,
  idPrefix,
  className,
  disabled = false,
}: {
  values: ResourceValues;
  onChange: (values: ResourceValues) => void;
  limits: ResourceLimits | null;
  idPrefix: string;
  className?: string;
  disabled?: boolean;
}) {
  const errors = validateResources(values, limits);
  return (
    <div className={className}>
      {RESOURCE_KEYS.map((key) => {
        const id = `${idPrefix}-${key}`;
        const limit = limits?.[key];
        const help =
          limit == null
            ? 'Loading available resources…'
            : key === 'cpuPercent'
              ? `Available: ${limit}% CPU (100% = 1 core).`
              : `Available: ${limit} MiB (${(limit / 1024).toFixed(2)} GiB).`;
        return (
          <div key={key} className="space-y-2">
            <Label htmlFor={id}>{labels[key]}</Label>
            <Input
              id={id}
              type="number"
              inputMode="numeric"
              min={1}
              max={limit}
              step={1}
              required
              value={values[key]}
              onChange={(event) => onChange({ ...values, [key]: event.target.value })}
              invalid={Boolean(errors[key])}
              disabled={disabled}
              aria-describedby={`${id}-help${errors[key] ? ` ${id}-error` : ''}`}
            />
            <p id={`${id}-help`} className="text-xs text-neutral-500 dark:text-neutral-400">
              {help}
            </p>
            {errors[key] && (
              <p id={`${id}-error`} className="text-xs text-red-600 dark:text-red-400" aria-live="polite">
                {errors[key]}
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}
