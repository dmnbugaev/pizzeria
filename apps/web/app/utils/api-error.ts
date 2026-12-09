import { apiErrorMessages, type ApiErrorBody } from '@anime-pizza/contracts';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly requestId: string | null;
  readonly details: Record<string, string[]> | null;

  constructor(status: number, body: Partial<ApiErrorBody> | null, fallbackMessage: string) {
    const code = body?.code ?? 'UNKNOWN';
    // Серверное message специфичнее кода («Неверный email или пароль.» при login 401
    // вместо общего UNAUTHORIZED). Маппинг по коду — фолбэк, когда message отсутствует.
    // Исключение — 429: throttler присылает английское «Too Many Requests»,
    // поэтому для rate-limit всегда показываем локализованный текст.
    super(
      status === 429
        ? 'Слишком много запросов. Подождите немного и повторите попытку.'
        : (body?.message ?? apiErrorMessages[code] ?? fallbackMessage),
    );
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.requestId = body?.requestId ?? null;
    this.details = body?.details ?? null;
  }
}

const FALLBACK_MESSAGE = 'Не удалось выполнить запрос. Проверьте соединение и попробуйте ещё раз.';

/** Извлекает русское сообщение из любой ошибки запроса. */
export function describeError(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error && error.name === 'AbortError') {
    return 'Запрос отменён.';
  }
  return FALLBACK_MESSAGE;
}
