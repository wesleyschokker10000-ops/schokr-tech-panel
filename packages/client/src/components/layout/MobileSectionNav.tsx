import type { ReactNode } from 'react';
import { useId } from 'react';
import { useNavigate } from 'react-router-dom';
import { Select } from '@/components/ui/Select';

export function MobileSectionNav({
  label,
  items,
  active,
}: {
  label: string;
  items: { to: string; label: string; icon: ReactNode }[];
  active: string;
}) {
  const navigate = useNavigate();
  const id = useId();
  return (
    <nav aria-label={`${label} sections`} className="flex items-center justify-between gap-4 px-3 py-2 md:hidden">
      <label htmlFor={id} className="min-w-0 truncate text-sm font-medium text-neutral-500 dark:text-neutral-400">
        {label}
      </label>
      <div className="w-48 min-w-0 shrink-0 max-w-[65%]">
        <Select
          id={id}
          value={active}
          onChange={(to) => void navigate(to)}
          options={items.map((item) => ({ value: item.to, label: item.label, icon: item.icon }))}
        />
      </div>
    </nav>
  );
}
