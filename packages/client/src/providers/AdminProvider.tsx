import { createContext, useMemo, useContext, useCallback, useState, useEffect, type ReactNode } from 'react';
import { useAuth } from './AuthProvider';
import { useApi } from '@/api/client';
const AdminContext = createContext({ allowed: false, loading: true });
export function AdminProvider({ children }: { children: ReactNode }) {
  const { token, user, isLoading: authLoading } = useAuth();
  const getToken = useCallback(() => token, [token]);
  const api = useApi(getToken);
  const [access, setAccess] = useState<{ allowed: boolean; loading: boolean; userId: string | null }>({
    allowed: false,
    loading: true,
    userId: null,
  });
  useEffect(() => {
    let alive = true;
    setAccess({ userId: user?.id ?? null, allowed: false, loading: !!user?.isAdmin });
    async function check() {
      if (!token || !user?.isAdmin) {
        if (alive) setAccess({ userId: user?.id ?? null, allowed: false, loading: false });
        return;
      }
      try {
        const r = await api.admin.access();
        if (alive) setAccess({ userId: user?.id ?? null, allowed: r.allowed, loading: false });
      } catch {
        if (alive) setAccess({ userId: user?.id ?? null, allowed: false, loading: false });
      }
    }
    const onFocus = () => {
      void check();
    };
    void check();
    const timer = window.setInterval(() => {
      if (!document.hidden) void check();
    }, 30000);
    window.addEventListener('focus', onFocus);
    return () => {
      alive = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [api, token, user?.id, user?.isAdmin]);
  const value = useMemo(
    () => ({
      allowed: !!user?.isAdmin && access.userId === user.id && access.allowed,
      loading: authLoading || (!!user?.isAdmin && (access.loading || access.userId !== user.id)),
    }),
    [user?.id, user?.isAdmin, access, authLoading],
  );
  return <AdminContext.Provider value={value}>{children}</AdminContext.Provider>;
}
export const useAdminAccess = () => useContext(AdminContext);
