/**
 * Держатель access-токена в памяти (никогда не в localStorage).
 * Отдельный модуль без зависимостей, чтобы избежать циклических импортов
 * между useApi и stores/auth.
 */
let accessToken: string | null = null;

export function getAccessToken(): string | null {
  return accessToken;
}

export function setAccessToken(token: string | null): void {
  accessToken = token;
}
