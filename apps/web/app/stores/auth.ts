import { computed, ref } from 'vue';
import { defineStore } from 'pinia';
import type { AuthUser, RegisterInput } from '@anime-pizza/contracts';
import { endpoints } from '~/utils/endpoints';
import { setAccessToken } from '~/utils/auth-token';
import { useApi } from '~/composables/useApi';

/** Сессия: access-токен только в памяти, refresh — httpOnly cookie (credentials: include). */
export const useAuthStore = defineStore('auth', () => {
  const user = ref<AuthUser | null>(null);
  const ready = ref(false);
  let restoring: Promise<void> | null = null;

  const isAuthenticated = computed(() => user.value !== null);
  const role = computed(() => user.value?.role ?? null);

  function setSession(nextUser: AuthUser, token: string): void {
    user.value = nextUser;
    setAccessToken(token);
    if (import.meta.client) localStorage.setItem('anime_pizza_has_session', '1');
  }

  function clearSession(): void {
    user.value = null;
    setAccessToken(null);
    if (import.meta.client) localStorage.removeItem('anime_pizza_has_session');
  }

  async function login(email: string, password: string): Promise<void> {
    const api = useApi();
    const result = await api.post<{ accessToken: string; user: AuthUser }>(
      endpoints.auth.login,
      { email, password },
      { skipAuthRetry: true },
    );
    setSession(result.user, result.accessToken);
  }

  async function register(input: RegisterInput): Promise<void> {
    const api = useApi();
    const result = await api.post<{ accessToken: string; user: AuthUser }>(
      endpoints.auth.register,
      input,
      { skipAuthRetry: true },
    );
    setSession(result.user, result.accessToken);
  }

  async function logout(): Promise<void> {
    const api = useApi();
    try {
      await api.post(endpoints.auth.logout, undefined, { skipAuthRetry: true });
    } finally {
      clearSession();
    }
  }

  /** Восстановление сессии по refresh-cookie при загрузке приложения. */
  async function restore(): Promise<void> {
    if (ready.value) return;
    if (restoring) return restoring;
    restoring = (async () => {
      const api = useApi();
      try {
        if (import.meta.client && !localStorage.getItem('anime_pizza_has_session')) {
          clearSession();
          return;
        }
        const result = await api.post<{ accessToken: string; user: AuthUser }>(
          endpoints.auth.refresh,
          undefined,
          { skipAuthRetry: true },
        );
        setSession(result.user, result.accessToken);
      } catch {
        clearSession();
      } finally {
        ready.value = true;
        restoring = null;
      }
    })();
    return restoring;
  }

  return { user, ready, isAuthenticated, role, setSession, clearSession, login, register, logout, restore };
});
