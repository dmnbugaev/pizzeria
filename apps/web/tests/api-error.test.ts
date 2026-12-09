import { describe, expect, it } from 'vitest';
import { apiErrorMessages } from '@anime-pizza/contracts';
import { ApiError, describeError } from '~/utils/api-error';

describe('ApiError', () => {
  it('предпочитает серверное сообщение — оно специфичнее кода', () => {
    const error = new ApiError(401, { code: 'UNAUTHORIZED', message: 'Неверный email или пароль.', requestId: 'r1' }, 'fallback');
    expect(error.message).toBe('Неверный email или пароль.');
    expect(error.code).toBe('UNAUTHORIZED');
    expect(error.status).toBe(401);
    expect(error.requestId).toBe('r1');
  });

  it('использует локализованное сообщение по коду, если серверное отсутствует', () => {
    const error = new ApiError(400, { code: 'INVALID_CONTACT_DATA', requestId: 'r2' }, 'fallback');
    expect(error.message).toBe(apiErrorMessages['INVALID_CONTACT_DATA']);
  });

  it('для неизвестного кода использует серверное сообщение', () => {
    const error = new ApiError(500, { code: 'SOME_NEW_CODE', message: 'server says no', requestId: 'r3' }, 'fallback');
    expect(error.message).toBe('server says no');
  });

  it('без тела использует fallback и код UNKNOWN', () => {
    const error = new ApiError(503, null, 'Сервер недоступен.');
    expect(error.code).toBe('UNKNOWN');
    expect(error.message).toBe('Сервер недоступен.');
    expect(error.details).toBeNull();
  });

  it('для 429 игнорирует английское сообщение throttler и показывает русский текст', () => {
    const error = new ApiError(429, { code: 'HTTP_ERROR', message: 'ThrottlerException: Too Many Requests', requestId: 'r4' }, 'fallback');
    expect(error.message).toBe('Слишком много запросов. Подождите немного и повторите попытку.');
    expect(error.status).toBe(429);
  });

  it('для 429 без тела тоже возвращает русский текст о лимите запросов', () => {
    const error = new ApiError(429, null, 'fallback');
    expect(error.message).toBe('Слишком много запросов. Подождите немного и повторите попытку.');
  });
});

describe('describeError', () => {
  it('возвращает сообщение ApiError', () => {
    const error = new ApiError(409, { code: 'RESOURCE_CONFLICT', message: 'Конфликт версии заказа.', requestId: 'r' }, 'f');
    expect(describeError(error)).toBe('Конфликт версии заказа.');
  });

  it('распознаёт отмену запроса', () => {
    const abort = new DOMException('aborted', 'AbortError');
    expect(describeError(abort)).toBe('Запрос отменён.');
  });

  it('для прочих ошибок возвращает общий текст', () => {
    expect(describeError(new Error('boom'))).toContain('Не удалось выполнить запрос');
    expect(describeError('строка')).toContain('Не удалось выполнить запрос');
    expect(describeError(null)).toContain('Не удалось выполнить запрос');
  });
});
