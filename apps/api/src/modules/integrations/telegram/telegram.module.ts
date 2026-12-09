import type {
  TelegramAttemptPort,
  TelegramErrorCode,
  TelegramFetch,
  TelegramModuleConfig,
  TelegramParseMode,
  TelegramSendCommand,
  TelegramSendResult,
} from './telegram.types.js';

export class TelegramConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TelegramConfigError';
  }
}

const TELEGRAM_MAX_TEXT_LENGTH = 4096;
const DEFAULT_TIMEOUT_MS = 10_000;
const CHAT_ID_PATTERN = /^(@[A-Za-z0-9_]{5,32}|-?\d{1,20})$/;

/** Маскирует токен в произвольном тексте перед записью в логи/ошибки. */
function redactToken(text: string, token: string | undefined): string {
  if (!token) {
    return text;
  }
  return text.split(token).join('***');
}

function mapHttpStatusToErrorCode(status: number): TelegramErrorCode {
  if (status === 401) return 'UNAUTHORIZED';
  if (status === 400) return 'INVALID_CHAT_ID';
  if (status === 403) return 'BOT_BLOCKED';
  if (status === 404) return 'CHAT_NOT_FOUND';
  if (status === 429) return 'RATE_LIMITED';
  return 'UNKNOWN';
}

function mapApiErrorCode(errorCode: number): TelegramErrorCode {
  return mapHttpStatusToErrorCode(errorCode);
}

interface TelegramApiResponse {
  ok: boolean;
  result?: { message_id?: number };
  error_code?: number;
  description?: string;
  parameters?: { retry_after?: number };
}

/**
 * Независимый модуль доставки сообщений в Telegram.
 *
 * НАМЕРЕННО не реализует доменный NotificationProvider: его контракт
 * (chat_id, text, parse_mode, ok/message_id/error) провайдер-специфичен.
 * Подключение к домену — только через TelegramNotificationAdapter.
 *
 * Режимы:
 *  - DEMO: сетевых вызовов НЕТ; результат детерминирован конфигурацией
 *    `demo.failOnChatId`; каждая попытка записывается через TelegramAttemptPort;
 *  - LIVE: вызовы Bot API только через инжектированный fetchFn и только при
 *    явно заданном botToken; токен никогда не попадает в логи и ошибки.
 */
export class TelegramModule {
  private readonly mode: 'DEMO' | 'LIVE';
  private readonly botToken?: string;
  private readonly fetchFn?: TelegramFetch;
  private readonly attempts: TelegramAttemptPort;
  private readonly failOnChatId: Readonly<Record<string, TelegramErrorCode>>;
  private readonly apiBaseUrl: string;
  private readonly timeoutMs: number;
  private demoMessageSequence = 0;

  constructor(config: TelegramModuleConfig) {
    this.mode = config.mode;
    this.attempts = config.attempts;
    this.failOnChatId = config.demo?.failOnChatId ?? {};
    this.apiBaseUrl = config.apiBaseUrl ?? 'https://api.telegram.org';
    this.timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS;

    if (this.mode === 'LIVE') {
      if (!config.botToken || !config.botToken.trim()) {
        throw new TelegramConfigError(
          'LIVE-режим Telegram требует явно заданного TELEGRAM_BOT_TOKEN',
        );
      }
      if (!config.fetchFn) {
        throw new TelegramConfigError(
          'LIVE-режим Telegram требует инжектированной функции fetch',
        );
      }
      this.botToken = config.botToken;
      this.fetchFn = config.fetchFn;
    }
  }

  async sendMessage(command: TelegramSendCommand): Promise<TelegramSendResult> {
    const parseMode = command.parseMode ?? 'HTML';

    const validationError = this.validateCommand(command);
    if (validationError !== null) {
      const result: TelegramSendResult = { ok: false, error: validationError };
      await this.record(command, parseMode, result);
      return result;
    }

    const result =
      this.mode === 'DEMO' ? this.sendDemo(command) : await this.sendLive(command, parseMode);
    await this.record(command, parseMode, result);
    return result;
  }

  private validateCommand(command: TelegramSendCommand) {
    if (!CHAT_ID_PATTERN.test(command.chatId)) {
      return {
        code: 'INVALID_CHAT_ID' as const,
        description: 'Некорректный идентификатор чата Telegram',
      };
    }
    if (!command.text.trim()) {
      return {
        code: 'UNKNOWN' as const,
        description: 'Текст сообщения не должен быть пустым',
      };
    }
    if (command.text.length > TELEGRAM_MAX_TEXT_LENGTH) {
      return {
        code: 'MESSAGE_TOO_LONG' as const,
        description: `Текст превышает лимит Telegram (${TELEGRAM_MAX_TEXT_LENGTH} символов)`,
      };
    }
    return null;
  }

  /** DEMO: никаких сетевых вызовов; детерминированный результат. */
  private sendDemo(command: TelegramSendCommand): TelegramSendResult {
    const forcedError = this.failOnChatId[command.chatId];
    if (forcedError !== undefined) {
      return {
        ok: false,
        error: { code: forcedError, description: `DEMO-отказ доставки: ${forcedError}` },
      };
    }
    this.demoMessageSequence += 1;
    return { ok: true, messageId: this.demoMessageSequence };
  }

  /** LIVE: Bot API sendMessage через инжектированный fetch. */
  private async sendLive(
    command: TelegramSendCommand,
    parseMode: TelegramParseMode,
  ): Promise<TelegramSendResult> {
    const token = this.botToken as string;
    const fetchFn = this.fetchFn as TelegramFetch;
    const url = `${this.apiBaseUrl}/bot${token}/sendMessage`;
    const payload: Record<string, unknown> = {
      chat_id: command.chatId,
      text: command.text,
      parse_mode: parseMode,
    };
    if (command.disableNotification !== undefined) {
      payload['disable_notification'] = command.disableNotification;
    }

    let response: Awaited<ReturnType<TelegramFetch>>;
    try {
      response = await fetchFn(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      // Сетевой сбой: токен из сообщения маскируется, URL не логируется.
      const raw = error instanceof Error ? error.message : 'network failure';
      return {
        ok: false,
        error: {
          code: 'NETWORK_ERROR',
          description: redactToken(raw, token),
        },
      };
    }

    let body: TelegramApiResponse;
    try {
      body = (await response.json()) as TelegramApiResponse;
    } catch {
      return {
        ok: false,
        error: {
          code: 'UNKNOWN',
          description: `Некорректный ответ Telegram Bot API (HTTP ${response.status})`,
        },
      };
    }

    if (!response.ok || !body.ok) {
      const apiErrorCode = body.error_code ?? response.status;
      const error: TelegramSendResult['error'] = {
        code: mapApiErrorCode(apiErrorCode),
        description: redactToken(body.description ?? `HTTP ${response.status}`, token),
        ...(body.parameters?.retry_after !== undefined
          ? { retryAfterSeconds: body.parameters.retry_after }
          : {}),
      };
      return { ok: false, error };
    }

    const messageId = body.result?.message_id;
    return messageId !== undefined ? { ok: true, messageId } : { ok: true };
  }

  private async record(
    command: TelegramSendCommand,
    parseMode: TelegramParseMode,
    result: TelegramSendResult,
  ): Promise<void> {
    await this.attempts.record({
      chatId: command.chatId,
      text: command.text,
      parseMode,
      mode: this.mode,
      ok: result.ok,
      ...(result.messageId !== undefined ? { messageId: result.messageId } : {}),
      ...(result.error !== undefined
        ? { errorCode: result.error.code, errorDescription: result.error.description }
        : {}),
    });
  }
}
