import type { ApiErrorBody } from '@anime-pizza/contracts';
import type { AuthUser } from '~/types/api';
import { endpoints } from '~/utils/endpoints';
import { ApiError } from '~/utils/api-error';
import { getAccessToken, setAccessToken } from '~/utils/auth-token';

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined | null>;
  /** Не пытаться обновить токен при 401 (для auth-эндпоинтов). */
  skipAuthRetry?: boolean;
  signal?: AbortSignal;
  /** Нестандартный ответ: сырой текст (например, BPMN XML). */
  responseType?: 'json' | 'text';
}

let refreshPromise: Promise<boolean> | null = null;

/**
 * Централизованный typed API-клиент.
 * - baseURL из runtimeConfig.public.apiBase;
 * - credentials: 'include' для refresh-cookie;
 * - Authorization: Bearer из памяти;
 * - один refresh-ретрай при 401;
 * - ошибки приводятся к ApiError с русскими сообщениями из contracts.
 */
export function useApi() {
  const config = useRuntimeConfig();
  const baseURL = config.public.apiBase as string;

  async function rawRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
    if (!path.startsWith('/auth/')) {
      const auth = useAuthStore();
      await auth.restore();
    }
    const headers: Record<string, string> = {
      Accept: options.responseType === 'text' ? '*/*' : 'application/json',
    };
    if (options.body !== undefined) headers['Content-Type'] = 'application/json';
    const token = getAccessToken();
    if (token) headers.Authorization = `Bearer ${token}`;

    let response: Response;
    try {
      const query = options.query
        ? '?' +
          Object.entries(options.query)
            .filter(([, v]) => v !== undefined && v !== null && v !== '')
            .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
            .join('&')
        : '';
      response = await fetch(`${baseURL}${path}${query === '?' ? '' : query}`, {
        method: options.method ?? 'GET',
        headers,
        credentials: 'include',
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        signal: options.signal,
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') throw error;
      throw new ApiError(0, null, 'Сервер недоступен. Проверьте соединение.');
    }

    if (response.status === 204) return undefined as T;

    const text = await response.text();
    if (options.responseType === 'text') {
      if (!response.ok) throw new ApiError(response.status, null, 'Запрос отклонён сервером.');
      return text as T;
    }
    const data: unknown = text ? JSON.parse(text) : null;

    if (!response.ok) {
      throw new ApiError(response.status, data as Partial<ApiErrorBody> | null, 'Запрос отклонён сервером.');
    }
    return data as T;
  }

  async function tryRefresh(): Promise<boolean> {
    refreshPromise ??= (async () => {
      try {
        const result = await rawRequest<{ accessToken: string; user: AuthUser }>(endpoints.auth.refresh, {
          method: 'POST',
          skipAuthRetry: true,
        });
        setAccessToken(result.accessToken);
        const auth = useAuthStore();
        auth.setSession(result.user, result.accessToken);
        return true;
      } catch {
        setAccessToken(null);
        const auth = useAuthStore();
        auth.clearSession();
        return false;
      } finally {
        queueMicrotask(() => {
          refreshPromise = null;
        });
      }
    })();
    return refreshPromise;
  }

  async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
    try {
      return await rawRequest<T>(path, options);
    } catch (error) {
      if (
        error instanceof ApiError &&
        error.status === 401 &&
        !options.skipAuthRetry &&
        !path.startsWith('/auth/')
      ) {
        const refreshed = await tryRefresh();
        if (refreshed) return rawRequest<T>(path, { ...options, skipAuthRetry: true });
      }
      throw error;
    }
  }

  return {
    request,
    get: <T>(path: string, query?: RequestOptions['query'], signal?: AbortSignal) =>
      request<T>(path, { query, signal }),
    getText: (path: string, query?: RequestOptions['query']) =>
      request<string>(path, { query, responseType: 'text' }),
    post: <T>(path: string, body?: unknown, options?: RequestOptions) =>
      request<T>(path, { ...options, method: 'POST', body }),
    patch: <T>(path: string, body?: unknown) => request<T>(path, { method: 'PATCH', body }),
    del: <T>(path: string) => request<T>(path, { method: 'DELETE' }),
    baseURL,
  };
}
