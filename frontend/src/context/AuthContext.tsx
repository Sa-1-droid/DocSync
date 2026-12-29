import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import api, {
  clearTokens,
  getAccessToken,
  getRefreshToken,
  setTokens,
  subscribeAuthCleared,
} from '../services/api';
import type { User } from '../types';

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  isAuthenticated: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (username: string, email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState<boolean>(true);

  const refreshUser = useCallback(async () => {
    const hasToken = Boolean(getAccessToken() || getRefreshToken());
    if (!hasToken) {
      setUser(null);
      return;
    }
    try {
      const { data } = await api.get<User>('/auth/profile/');
      setUser(data);
    } catch {
      clearTokens();
      setUser(null);
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      await refreshUser();
      if (active) setLoading(false);
    })();
    const unsubscribe = subscribeAuthCleared(() => {
      setUser(null);
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [refreshUser]);

  const login = useCallback(async (email: string, password: string) => {
    const { data } = await api.post<{ access: string; refresh: string }>('/auth/login/', {
      email: email.trim().toLowerCase(),
      password,
    });
    setTokens(data.access, data.refresh);
    const profile = await api.get<User>('/auth/profile/');
    setUser(profile.data);
  }, []);

  const register = useCallback(async (username: string, email: string, password: string) => {
    const { data } = await api.post<{ user?: User; access?: string; refresh?: string }>(
      '/auth/register/',
      {
        username: username.trim(),
        email: email.trim().toLowerCase(),
        password,
      },
    );
    if (data.access && data.refresh) {
      setTokens(data.access, data.refresh);
      setUser(data.user ?? (await api.get<User>('/auth/profile/')).data);
      return;
    }
    await login(email, password);
  }, [login]);

  const logout = useCallback(async () => {
    const refresh = getRefreshToken();
    try {
      if (refresh) {
        await api.post('/auth/logout/', { refresh });
      }
    } catch {
      // Clear local session even if token was already expired or revoked.
    } finally {
      clearTokens();
      setUser(null);
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        isAuthenticated: Boolean(user),
        login,
        register,
        logout,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
