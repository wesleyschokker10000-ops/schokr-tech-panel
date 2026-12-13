import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useApi, type UserProfile } from '@/api/client';
import { resetPlusIntro } from '@/utils/plusIntro';

type User = UserProfile;

interface AuthContextValue {
  token: string | null;
  user: User | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (identifier: string, password: string, capToken?: string) => Promise<void>;
  register: (
    email: string,
    username: string,
    password: string,
    referralCode?: string,
    capToken?: string,
  ) => Promise<void>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

function getStoredToken(): string | null {
  try {
    const ls = localStorage.getItem('manhattan_token');
    if (ls) return ls;
  } catch {}
  return null;
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [token, setToken] = useState<string | null>(getStoredToken());
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const getTokenFn = useCallback(() => token, [token]);
  const api = useApi(getTokenFn);

  const persistToken = useCallback((t: string | null) => {
    setToken(t);
    try {
      if (t) localStorage.setItem('manhattan_token', t);
      else localStorage.removeItem('manhattan_token');
    } catch {}
  }, []);

  const refreshUser = useCallback(async () => {
    if (!token) {
      setUser(null);
      return;
    }
    try {
      const data = await api.auth.me();
      setUser(data.user);
    } catch {
      setUser(null);
    }
  }, [api, token]);

  // Check auth state on mount and when token changes
  useEffect(() => {
    let ignore = false;
    async function run() {
      try {
        if (!token) {
          if (!ignore) setUser(null);
        } else {
          try {
            const data = await api.auth.me();
            if (!ignore) setUser(data.user);
          } catch {
            if (!ignore) setUser(null);
          }
        }
      } finally {
        if (!ignore) setIsLoading(false);
      }
    }
    void run();
    return () => {
      ignore = true;
    };
  }, [token, api]);

  const login = useCallback(
    async (identifier: string, password: string, capToken?: string) => {
      const res = await api.auth.login({ identifier, password, capToken });
      const data = await api.auth.me(res.token);
      resetPlusIntro();
      persistToken(res.token);
      setUser(data.user);
    },
    [api, persistToken],
  );

  const register = useCallback(
    async (email: string, username: string, password: string, referralCode?: string, capToken?: string) => {
      const res = await api.auth.register({ email, username, password, referralCode, capToken });
      const data = await api.auth.me(res.token);
      resetPlusIntro();
      persistToken(res.token);
      setUser(data.user);
    },
    [api, persistToken],
  );

  const logout = useCallback(async () => {
    try {
      await api.auth.logout();
    } catch {}
    resetPlusIntro();
    persistToken(null);
    setUser(null);
  }, [api, persistToken]);

  const value = useMemo<AuthContextValue>(
    () => ({
      token,
      user,
      isAuthenticated: !!token && !!user,
      isLoading,
      login,
      register,
      logout,
      refreshUser,
    }),
    [token, user, isLoading, login, register, logout, refreshUser],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
