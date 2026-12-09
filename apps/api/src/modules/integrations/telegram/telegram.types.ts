/**
 * Провайдер-специфичный контракт Telegram (Bot API).
 * Независим от доменного контракта уведомлений: получатель — chat_id,
 * тело — text + parse_mode, результат — ok/message_id/error.
 * Нормализацию в доменный контракт выполняет TelegramNotificationAdapter.
 */

export type TelegramParseMode = 'HTML' | 'MarkdownV2';

export interface TelegramSendCommand {
  /** Идентификатор чата Telegram (числовой id или @username). */
  readonly chatId: string;
  readonly text: string;
  readonly parseMode?: TelegramParseMode;
  readonly disableNotification?: boolean;
}

export type TelegramErrorCode =
  | 'CHAT_NOT_FOUND'
  | 'BOT_BLOCKED'
  | 'MESSAGE_TOO_LONG'
  | 'RATE_LIMITED'
  | 'INVALID_CHAT_ID'
  | 'NETWORK_ERROR'
  | 'UNAUTHORIZED'
  | 'UNKNOWN';

export interface TelegramErrorInfo {
  readonly code: TelegramErrorCode;
  readonly description: string;
  /** Значение retry_after из ответа Bot API при ограничении частоты. */
  readonly retryAfterSeconds?: number;
}

export interface TelegramSendResult {
  readonly ok: boolean;
  readonly messageId?: number;
  readonly error?: TelegramErrorInfo;
}

/** Записанная попытка доставки (для аудита и DEMO-режима). */
export interface TelegramAttemptRecord {
  readonly chatId: string;
  readonly text: string;
  readonly parseMode: TelegramParseMode;
  readonly mode: 'DEMO' | 'LIVE';
  readonly ok: boolean;
  readonly messageId?: number;
  readonly errorCode?: TelegramErrorCode;
  readonly errorDescription?: string;
}

/** Порт журнала попыток доставки Telegram. Production-реализация — поверх БД. */
export interface TelegramAttemptPort {
  record(attempt: TelegramAttemptRecord): Promise<void>;
}

/** Минимальный срез fetch, необходимый LIVE-режиму (инжектируется). */
export type TelegramFetch = (
  url: string,
  init: {
    method: 'POST';
    headers: Record<string, string>;
    body: string;
    signal?: AbortSignal;
  },
) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}>;

export interface TelegramDemoScenarios {
  /**
   * Детерминированные отказы DEMO-режима: chatId → код ошибки.
   * Без random: один и тот же chatId всегда даёт один и тот же результат.
   */
  readonly failOnChatId?: Readonly<Record<string, TelegramErrorCode>>;
}

export interface TelegramModuleConfig {
  readonly mode: 'DEMO' | 'LIVE';
  /** Обязателен в LIVE-режиме; никогда не попадает в логи и ошибки. */
  readonly botToken?: string;
  /** Обязателен в LIVE-режиме: сетевой вызов выполняется только через него. */
  readonly fetchFn?: TelegramFetch;
  readonly attempts: TelegramAttemptPort;
  readonly demo?: TelegramDemoScenarios;
  /** Точка входа Bot API; переопределяется в тестах. */
  readonly apiBaseUrl?: string;
  readonly timeoutMs?: number;
}
