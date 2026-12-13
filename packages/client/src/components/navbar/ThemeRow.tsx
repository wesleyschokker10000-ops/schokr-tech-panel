import { useBonusRitual } from '@/components/halloween/useBonusRitual';
import { HiddenPumpkin } from '@/components/halloween/HiddenPumpkin';
import { useTheme } from '@/providers/ThemeProvider';
import { Switch } from '@/components/ui/Switch';
import { cn } from '@/utils/cn';
import { SunIcon, MoonIcon } from '@heroicons/react/24/outline';

export function ThemeRow() {
  const { resolvedTheme, setTheme } = useTheme();
  const ritual = useBonusRitual('bonus-eclipse');
  const isDark = resolvedTheme === 'dark';

  return (
    <div className="flex items-center gap-3 px-2.5 py-2">
      <HiddenPumpkin id="bonus-eclipse" />
      <HiddenPumpkin id="moon" className="-ml-2 -mr-2" />
      <span className="flex-1 text-sm font-medium text-neutral-700 dark:text-neutral-300">Theme</span>
      <div className="flex items-center gap-2.5">
        <SunIcon
          aria-hidden="true"
          className={cn('h-4 w-4 transition-colors', isDark ? 'text-neutral-500' : 'text-neutral-700')}
        />
        <Switch
          checked={isDark}
          onChange={(dark) => {
            setTheme(dark ? 'dark' : 'light');
            ritual(dark ? 'dark' : 'light');
          }}
          label="Dark theme"
        />
        <MoonIcon
          aria-hidden="true"
          className={cn('h-4 w-4 transition-colors', isDark ? 'text-neutral-200' : 'text-neutral-400')}
        />
      </div>
    </div>
  );
}
