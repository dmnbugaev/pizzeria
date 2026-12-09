import { describe, expect, it, vi } from 'vitest';
import { TelegramConfigError, TelegramModule } from './telegram.module.js';
import type {
  TelegramAttemptPort,
  TelegramAttemptRecord,
  TelegramFetch,
} from './telegram.types.js';

class InMemoryTelegramAttempts implements TelegramAttemptPort {
  readonly records: TelegramAttemptRecord[] = [];
  record(attempt: TelegramAttemptRecord): Promise<void> {
    this.records.push(attempt);
    return Promise.resolve();
  }
}

const SECRET_TOKEN = '123456:SECRET-DEMO-TOKEN-do-not-leak';

function liveConfig(attempts: TelegramAttemptPort, fetchFn: TelegramFetch) {
  return {
    mode: 'LIVE' as const,
    botToken: SECRET_TOKEN,
    fetchFn,
    attempts,
    apiBaseUrl: 'https://telegram.test',
  };
}

function jsonResponse(status: number, body: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  };
}

describe('TelegramModule DEMO', () => {
  it('не выполняет сетевых вызовов и записывает попытку через порт', async () => {
    const attempts = new InMemoryTelegramAttempts();
    const forbiddenFetch = vi.fn(() => {
      throw new Error('Сеть запрещена в DEMO-режиме');
    });
    const telegram = new TelegramModule({
      mode: 'DEMO',
      attempts,
      // fetchFn специально «ядовитый»: любое обращение к сети взорвёт тест.
      fetchFn: forbiddenFetch as unknown as TelegramFetch,
    });

    const result = await telegram.sendMessage({ chatId: '12345678', text: 'Заказ готов' });

    expect(result).toEqual({ ok: true, messageId: 1 });
    expect(forbiddenFetch).not.toHaveBeenCalled();
    expect(attempts.records).toHaveLength(1);
    expect(attempts.records[0]).toMatchObject({
      chatId: '12345678',
      text: 'Заказ готов',
      parseMode: 'HTML',
      mode: 'DEMO',
      ok: true,
      messageId: 1,
    });
  });

  it('управляемые отказы: детерминированный сценарий по chatId без random', async () => {
    const attempts = new InMemoryTelegramAttempts();
    const telegram = new TelegramModule({
      mode: 'DEMO',
      attempts,
      demo: { failOnChatId: { '-1001': 'BOT_BLOCKED', '-1002': 'CHAT_NOT_FOUND' } },
    });

    const blocked = await telegram.sendMessage({ chatId: '-1001', text: 'Тест' });
    const missing = await telegram.sendMessage({ chatId: '-1002', text: 'Тест' });
    const fine = await telegram.sendMessage({ chatId: '-1003', text: 'Тест' });

    expect(blocked.ok).toBe(false);
    expect(blocked.error?.code).toBe('BOT_BLOCKED');
    expect(missing.error?.code).toBe('CHAT_NOT_FOUND');
    expect(fine.ok).toBe(true);
    expect(attempts.records.map((r) => r.ok)).toEqual([false, false, true]);
    expect(attempts.records[0]?.errorCode).toBe('BOT_BLOCKED');
  });

  it('валидация: некорректный chatId и слишком длинный текст', async () => {
    const attempts = new InMemoryTelegramAttempts();
    const telegram = new TelegramModule({ mode: 'DEMO', attempts });

    const badChat = await telegram.sendMessage({ chatId: 'not a chat', text: 'Тест' });
    const tooLong = await telegram.sendMessage({
      chatId: '12345',
      text: 'x'.repeat(4097),
    });

    expect(badChat.error?.code).toBe('INVALID_CHAT_ID');
    expect(tooLong.error?.code).toBe('MESSAGE_TOO_LONG');
  });
});

describe('TelegramModule LIVE', () => {
  it('требует явной конфигурации: без токена или fetch — ошибка конфигурации', () => {
    const attempts = new InMemoryTelegramAttempts();
    expect(() => new TelegramModule({ mode: 'LIVE', attempts })).toThrow(TelegramConfigError);
    expect(
      () =>
        new TelegramModule({
          mode: 'LIVE',
          botToken: SECRET_TOKEN,
          attempts,
        }),
    ).toThrow(TelegramConfigError);
  });

  it('успешная отправка через инжектированный fetch: chat_id, text, parse_mode', async () => {
    const attempts = new InMemoryTelegramAttempts();
    const fetchFn = vi.fn<TelegramFetch>(() =>
      Promise.resolve(jsonResponse(200, { ok: true, result: { message_id: 42 } })),
    );
    const telegram = new TelegramModule(liveConfig(attempts, fetchFn));

    const result = await telegram.sendMessage({
      chatId: '777',
      text: '<b>Заказ</b> готов',
      parseMode: 'HTML',
    });

    expect(result).toEqual({ ok: true, messageId: 42 });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFn.mock.calls[0]!;
    expect(url).toBe(`https://telegram.test/bot${SECRET_TOKEN}/sendMessage`);
    expect(JSON.parse(init.body)).toEqual({
      chat_id: '777',
      text: '<b>Заказ</b> готов',
      parse_mode: 'HTML',
    });
    expect(attempts.records[0]).toMatchObject({ mode: 'LIVE', ok: true, messageId: 42 });
  });

  it('ошибка Bot API 403 → BOT_BLOCKED с описанием', async () => {
    const attempts = new InMemoryTelegramAttempts();
    const fetchFn = vi.fn<TelegramFetch>(() =>
      Promise.resolve(
        jsonResponse(403, {
          ok: false,
          error_code: 403,
          description: 'Forbidden: bot was blocked by the user',
        }),
      ),
    );
    const telegram = new TelegramModule(liveConfig(attempts, fetchFn));

    const result = await telegram.sendMessage({ chatId: '777', text: 'Тест' });

    expect(result.ok).toBe(false);
    expect(result.error?.code).toBe('BOT_BLOCKED');
    expect(result.error?.description).toContain('blocked');
  });

  it('429 → RATE_LIMITED с retry_after из ответа', async () => {
    const attempts = new InMemoryTelegramAttempts();
    const fetchFn = vi.fn<TelegramFetch>(() =>
      Promise.resolve(
        jsonResponse(429, {
          ok: false,
          error_code: 429,
          description: 'Too Many Requests',
          parameters: { retry_after: 17 },
        }),
      ),
    );
    const telegram = new TelegramModule(liveConfig(attempts, fetchFn));

    const result = await telegram.sendMessage({ chatId: '777', text: 'Тест' });

    expect(result.error?.code).toBe('RATE_LIMITED');
    expect(result.error?.retryAfterSeconds).toBe(17);
  });

  it('сетевой сбой → NETWORK_ERROR, токен замаскирован в ошибке и журнале', async () => {
    const attempts = new InMemoryTelegramAttempts();
    const fetchFn = vi.fn<TelegramFetch>(() =>
      Promise.reject(
        new Error(`connect ECONNREFUSED https://telegram.test/bot${SECRET_TOKEN}/sendMessage`),
      ),
    );
    const telegram = new TelegramModule(liveConfig(attempts, fetchFn));

    const result = await telegram.sendMessage({ chatId: '777', text: 'Тест' });

    expect(result.error?.code).toBe('NETWORK_ERROR');
    expect(result.error?.description).not.toContain(SECRET_TOKEN);
    expect(result.error?.description).toContain('***');
    expect(attempts.records[0]?.errorDescription).not.toContain(SECRET_TOKEN);
  });
});
