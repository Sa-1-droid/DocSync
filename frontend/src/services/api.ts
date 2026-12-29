import axios, { AxiosError, type InternalAxiosRequestConfig } from 'axios';

const API_BASE_URL = (import.meta.env.VITE_API_URL as string | undefined) || 'http://localhost:8000/api';
const ACCESS_KEY = 'access';
const REFRESH_KEY = 'refresh';

export function getAccessToken(): string | null {
  return localStorage.getItem(ACCESS_KEY);
}

export function getRefreshToken(): string | null {
  return localStorage.getItem(REFRESH_KEY);
}

export function setTokens(access: string, refresh?: string): void {
  localStorage.setItem(ACCESS_KEY, access);
  if (refresh) {
    localStorage.setItem(REFRESH_KEY, refresh);
  }
}

export function clearTokens(): void {
  localStorage.removeItem(ACCESS_KEY);
  localStorage.removeItem(REFRESH_KEY);
}

export function getWsBaseUrl(): string {
  const envWs = import.meta.env.VITE_WS_URL as string | undefined;
  if (envWs) return envWs.replace(/\/+$/, '');
  const httpUrl = API_BASE_URL.replace(/\/api\/?$/, '');
  return httpUrl.replace(/^http/, 'ws') + '/ws';
}

type AuthClearedListener = () => void;
const authClearedListeners = new Set<AuthClearedListener>();

export function subscribeAuthCleared(listener: AuthClearedListener): () => void {
  authClearedListeners.add(listener);
  return () => {
    authClearedListeners.delete(listener);
  };
}

function notifyAuthCleared(): void {
  authClearedListeners.forEach((fn) => fn());
}

const api = axios.create({
  baseURL: API_BASE_URL,
});

api.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  const token = getAccessToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

let refreshPromise: Promise<string | null> | null = null;

export async function refreshAccessToken(): Promise<string | null> {
  if (refreshPromise) return refreshPromise;
  const refresh = getRefreshToken();
  if (!refresh) {
    clearTokens();
    notifyAuthCleared();
    return null;
  }

  refreshPromise = axios
    .post<{ access: string; refresh?: string }>(`${API_BASE_URL}/auth/refresh/`, { refresh })
    .then(({ data }) => {
      setTokens(data.access, data.refresh);
      return data.access;
    })
    .catch(() => {
      clearTokens();
      notifyAuthCleared();
      return null;
    })
    .finally(() => {
      refreshPromise = null;
    });

  return refreshPromise;
}

const AUTH_BYPASS_PATHS = ['/auth/login/', '/auth/register/', '/auth/refresh/', '/auth/logout/'];

interface RetriableConfig extends InternalAxiosRequestConfig {
  _retry?: boolean;
}

api.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const original = error.config as RetriableConfig | undefined;
    if (!original || error.response?.status !== 401 || original._retry) {
      return Promise.reject(error);
    }

    const requestUrl = original.url || '';
    if (AUTH_BYPASS_PATHS.some((path) => requestUrl.includes(path))) {
      return Promise.reject(error);
    }

    original._retry = true;
    const newAccess = await refreshAccessToken();
    if (!newAccess) {
      return Promise.reject(error);
    }

    original.headers.Authorization = `Bearer ${newAccess}`;
    return api(original);
  },
);

export function extractApiError(err: unknown, fallback = 'Something went wrong. Please try again.'): string {
  if (axios.isAxiosError(err)) {
    const data = err.response?.data;
    if (!data) return err.message || fallback;
    if (typeof data === 'string') return data;
    if (typeof data.detail === 'string') return data.detail;
    const messages: string[] = [];
    for (const [key, value] of Object.entries(data)) {
      if (Array.isArray(value)) {
        messages.push(`${key}: ${value.join(' ')}`);
      } else if (typeof value === 'string') {
        messages.push(`${key}: ${value}`);
      }
    }
    if (messages.length > 0) return messages.join(' ');
  }
  return fallback;
}

export default api;
