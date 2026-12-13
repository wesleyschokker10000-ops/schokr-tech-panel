import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { BonusPumpkinId, HalloweenStatus } from '@heliactyl/types/halloween';
import { useAuth } from './AuthProvider';
import { useApi } from '@/api/client';

interface HalloweenContextValue {
  status: HalloweenStatus | null;
  error: string | null;
  disabled: boolean;
  setDisabled: (disabled: boolean) => void;
  refresh: () => Promise<void>;
  ritual: (id: BonusPumpkinId, action: string) => void;
}
const HalloweenContext = createContext<HalloweenContextValue | null>(null);
export function HalloweenProvider({ children }: { children: ReactNode }) {
  const { token, user } = useAuth();
  const getToken = useCallback(() => token, [token]);
  const api = useApi(getToken);
  const [record, setRecord] = useState<{ userId: string; status: HalloweenStatus } | null>(null);
  const ritualQueue = useRef<Promise<void>>(Promise.resolve());
  const currentAuth = useRef(token);
  currentAuth.current = token;
  const [error, setError] = useState<string | null>(null);
  const [preference, setPreference] = useState<{ key: string; disabled: boolean } | null>(null);
  const key = `ph:halloween-2026:disabled:${user?.id ?? 'guest'}`;
  const readPreference = useCallback(() => {
    try {
      return localStorage.getItem(key) === 'true';
    } catch {
      return false;
    }
  }, [key]);
  const disabled = preference?.key === key ? preference.disabled : readPreference();
  const setDisabled = useCallback(
    (value: boolean) => {
      setPreference({ key, disabled: value });
      try {
        localStorage.setItem(key, String(value));
      } catch {
        /* Private browsers may disable storage. */
      }
    },
    [key],
  );
  const refresh = useCallback(async () => {
    if (!token || !user) return;
    try {
      const status = await api.halloween.status();
      setRecord({ userId: user.id, status });
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load the Halloween event.');
    }
  }, [api, token, user?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    let alive = true;
    if (!token || !user) {
      setRecord(null);
      setError(null);
      return;
    }
    void api.halloween
      .status()
      .then((status) => {
        if (alive) {
          setRecord({ userId: user.id, status });
          setError(null);
        }
      })
      .catch((e) => {
        if (alive) setError(e instanceof Error ? e.message : 'Could not load the Halloween event.');
      });
    const onFocus = () => {
      if (!document.hidden) void refresh();
    };
    window.addEventListener('focus', onFocus);
    return () => {
      alive = false;
      window.removeEventListener('focus', onFocus);
    };
  }, [api, token, user?.id, refresh]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === key) setPreference({ key, disabled: event.newValue === 'true' });
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [key]);
  const status = record?.userId === user?.id ? (record?.status ?? null) : null;
  const ritual = useCallback(
    (id: BonusPumpkinId, action: string) => {
      if (!token || !user?.discordId || !status?.active || disabled || status.bonus?.unlocked.includes(id)) return;
      // Preserve click order even on slow connections. Never replay queued actions for another account.
      ritualQueue.current = ritualQueue.current
        .then(async () => {
          if (currentAuth.current !== token) return;
          const result = await api.halloween.action(id, action);
          if (result.unlocked && currentAuth.current === token) {
            setRecord((previous) => {
              if (previous?.userId !== user.id || !previous.status.bonus) return previous;
              const bonus = previous.status.bonus;
              return {
                ...previous,
                status: { ...previous.status, bonus: { ...bonus, unlocked: [...new Set([...bonus.unlocked, id])] } },
              };
            });
          }
        })
        .catch(() => {
          /* A puzzle must never interrupt the action it accompanies. */
        });
    },
    [api, token, user?.id, user?.discordId, status, disabled],
  );
  const value = useMemo(
    () => ({ status, error, disabled, setDisabled, refresh, ritual }),
    [status, error, disabled, setDisabled, refresh, ritual],
  );
  return <HalloweenContext.Provider value={value}>{children}</HalloweenContext.Provider>;
}
export function useHalloween() {
  const context = useContext(HalloweenContext);
  if (!context) throw new Error('HalloweenProvider is required');
  return context;
}

export const useOptionalHalloween = () => useContext(HalloweenContext);
