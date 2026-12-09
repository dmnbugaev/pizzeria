import { describe, expect, it } from 'vitest';
import {
  escapeTelegramHtml,
  TelegramNotificationAdapter,
  type TelegramChatIdResolver,
} from './telegram-notification.adapter.js';
import { TelegramModule } from './telegram.module.js';
import type {
  TelegramAttemptPort,
  TelegramAttemptRecord,
} from './telegram.types.js';
import type { OutgoingNotification } from '../../notifications/domain/notification-provider.port.js';

class InMemoryTelegramAttempts implements TelegramAttemptPort {
  readonly records: TelegramAttemptRecord[] = [];
  record(attempt: TelegramAttemptRecord): Promise<void> {
    this.records.push(attempt);
    return Promise.resolve();
  }
}

function notification(overrides: Partial<OutgoingNotification> = {}): OutgoingNotification {
  return {
    recipientId: 'user-1',
    channel: 'TELEGRAM',
    title: 'Заказ <готов>',
    body: 'Заказ №A-1 & скидка.',
    orderId: 'order-1',
    dedupeKey: 'order:order-1:ORDER_READY',
    metadata: { telegramChatId: '424242' },
    ...overrides,
  };
}

describe('escapeTelegramHtml', () => {
  it('экранирует &, <, > для parse_mode=HTML', () => {
    expect(escapeTelegramHtml('a < b & c > d')).toBe('a &lt; b &amp; c &gt; d');
  });
});

describe('TelegramNotificationAdapter', () => {
  it('нормализует payload: chatId из metadata, title жирным + body в HTML', async () => {
    const attempts = new InMemoryTelegramAttempts();
    const adapter = new TelegramNotificationAdapter(
      new TelegramModule({ mode: 'DEMO', attempts }),
    );

    const outcome = await adapter.send(notification());

    expect(outcome.status).toBe('SENT');
    expect(outcome.providerMessageId).toBe('1');
    const sent = attempts.records[0];
    expect(sent?.chatId).toBe('424242');
    expect(sent?.parseMode).toBe('HTML');
    expect(sent?.text).toBe(
      '<b>Заказ &lt;готов&gt;</b>\nЗаказ №A-1 &amp; скидка.',
    );
  });

  it('chatId через порт-резолвер, если metadata отсутствует', async () => {
    const attempts = new InMemoryTelegramAttempts();
    const resolver: TelegramChatIdResolver = {
      resolveChatId: (userId: string) =>
        Promise.resolve(userId === 'user-1' ? '777000' : null),
    };
    const adapter = new TelegramNotificationAdapter(
      new TelegramModule({ mode: 'DEMO', attempts }),
      resolver,
    );

    const outcome = await adapter.send(notification({ metadata: undefined }));

    expect(outcome.status).toBe('SENT');
    expect(attempts.records[0]?.chatId).toBe('777000');
  });

  it('Telegram не привязан → FAILED с доменным кодом CHAT_NOT_LINKED (без исключения)', async () => {
    const attempts = new InMemoryTelegramAttempts();
    const adapter = new TelegramNotificationAdapter(
      new TelegramModule({ mode: 'DEMO', attempts }),
    );

    const outcome = await adapter.send(notification({ metadata: undefined }));

    expect(outcome.status).toBe('FAILED');
    expect(outcome.errorCode).toBe('CHAT_NOT_LINKED');
    expect(outcome.errorMessage).toContain('Telegram не привязан');
    expect(attempts.records).toHaveLength(0);
  });

  it('нормализует ошибки провайдера: BOT_BLOCKED → FAILED с русским сообщением', async () => {
    const attempts = new InMemoryTelegramAttempts();
    const adapter = new TelegramNotificationAdapter(
      new TelegramModule({
        mode: 'DEMO',
        attempts,
        demo: { failOnChatId: { '424242': 'BOT_BLOCKED' } },
      }),
    );

    const outcome = await adapter.send(notification());

    expect(outcome.status).toBe('FAILED');
    expect(outcome.errorCode).toBe('BOT_BLOCKED');
    expect(outcome.errorMessage).toBe(
      'Пользователь заблокировал бота. Уведомление не доставлено.',
    );
  });

  it('TelegramModule не реализует NotificationProvider (независимость модуля)', () => {
    const module = new TelegramModule({
      mode: 'DEMO',
      attempts: new InMemoryTelegramAttempts(),
    });
    // У модуля нет ни channel, ни send(): это провайдер-специфичный контракт.
    expect('channel' in module).toBe(false);
    expect('send' in module).toBe(false);
    expect(typeof module.sendMessage).toBe('function');
  });
});
