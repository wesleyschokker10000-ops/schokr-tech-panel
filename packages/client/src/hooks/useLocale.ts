import { useSyncExternalStore } from 'react';
import { getLanguage } from '@/i18n';

function subscribe(onChange: () => void) {
  window.addEventListener('app:lang', onChange);
  return () => window.removeEventListener('app:lang', onChange);
}

/** Re-render locale-aware dates and numbers immediately after a language change. */
export function useLocale() {
  return useSyncExternalStore(subscribe, getLanguage, () => 'en' as const);
}
