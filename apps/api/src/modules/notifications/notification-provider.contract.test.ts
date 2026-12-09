import { describe, expect, it } from 'vitest';
import type {
  NotificationProvider,
  OutgoingNotification,
} from './domain/notification-provider.port.js';
import type {
  DeliveryAttemptRecord,
  NewNotificationRecord,
  NotificationRepositoryPort,
  StoredNotification,
  StoredNotificationStatus,
} from './domain/notification-repository.port.js';
import { InAppNotificationProvider } from './in-app-notification.provider.js';
import { NotificationService } from './notification.service.js';
import { TelegramModule } from '../integrations/telegram/telegram.module.js';
import { TelegramNotificationAdapter } from '../integrations/telegram/telegram-notification.adapter.js';
import type {
  TelegramAttemptPort,
  TelegramAttemptRecord,
} from '../integrations/telegram/telegram.types.js';

/** In-memory реализация порта репозитория уведомлений (только для тестов). */
class InMemoryNotificationRepository implements NotificationRepositoryPort {
  readonly notifications: StoredNotification[] = [];
  readonly attempts: DeliveryAttemptRecord[] = [];
  private sequence = 0;

  findByDedupeKey(userId: string, dedupeKey: string): Promise<StoredNotification | null> {
    const found =
      this.notifications.find((n) => n.userId === userId && n.dedupeKey === dedupeKey) ?? null;
    return Promise.resolve(found);
  }

  createNotification(record: NewNotificationRecord): Promise<StoredNotification> {
    this.sequence += 1;
    const stored: StoredNotification = {
      id: `ntf-${String(this.sequence).padStart(4, '0')}`,
      userId: record.userId,
      orderId: record.orderId ?? null,
      channel: record.channel,
      title: record.title,
      body: record.body,
      dedupeKey: record.dedupeKey,
      status: 'PENDING',
      createdAt: new Date('2026-12-08T12:00:00Z'),
    };
    this.notifications.push(stored);
    return Promise.resolve(stored);
  }

  nextAttemptNo(notificationId: string): Promise<number> {
    return Promise.resolve(
      this.attempts.filter((a) => a.notificationId === notificationId).length + 1,
    );
  }

  recordAttempt(record: DeliveryAttemptRecord): Promise<void> {
    this.attempts.push(record);
    return Promise.resolve();
  }

  updateStatus(notificationId: string, status: StoredNotificationStatus): Promise<void> {
    const found = this.notifications.find((n) => n.id === notificationId);
    if (found) {
      (found as { status: StoredNotificationStatus }).status = status;
    }
    return Promise.resolve();
  }
}

class InMemoryTelegramAttempts implements TelegramAttemptPort {
  readonly records: TelegramAttemptRecord[] = [];
  record(attempt: TelegramAttemptRecord): Promise<void> {
    this.records.push(attempt);
    return Promise.resolve();
  }
}

function baseNotification(overrides: Partial<OutgoingNotification> = {}): OutgoingNotification {
  return {
    recipientId: 'user-1',
    channel: 'IN_APP',
    title: 'Заказ оформлен',
    body: 'Заказ №A-1 успешно оформлен.',
    orderId: 'order-1',
    dedupeKey: 'order:order-1:ORDER_PLACED',
    ...overrides,
  };
}

/**
 * Контрактные тесты взаимозаменяемости провайдеров уведомлений:
 * один и тот же набор проверок выполняется для InAppNotificationProvider
 * и TelegramNotificationAdapter (DEMO) — оба реализуют NotificationProvider
 * и подключаются к NotificationService без изменений последнего.
 */
function describeNotificationProviderContract(
  name: string,
  factory: () => {
    provider: NotificationProvider;
    notification: OutgoingNotification;
  },
) {
  describe(`контракт NotificationProvider: ${name}`, () => {
    it('успешная доставка → SENT с идентификатором сообщения провайдера', async () => {
      const { provider, notification } = factory();

      const outcome = await provider.send(notification);

      expect(outcome.status).toBe('SENT');
      expect(outcome.providerMessageId).toBeDefined();
      expect(outcome.attemptNo).toBeGreaterThanOrEqual(1);
    });

    it('повторная отправка с тем же dedupeKey не выбрасывает исключение', async () => {
      const { provider, notification } = factory();

      const first = await provider.send(notification);
      const second = await provider.send(notification);

      expect(first.status).toBe('SENT');
      expect(['SENT', 'FAILED']).toContain(second.status);
    });

    it('провайдер адресуется через NotificationService по каналу без изменения сервиса', async () => {
      const { provider, notification } = factory();
      const service = new NotificationService([provider]);

      const outcome = await service.send(notification);

      expect(outcome.status).toBe('SENT');
      expect(service.registeredChannels()).toContain(provider.channel);
    });
  });
}

describeNotificationProviderContract('InAppNotificationProvider', () => ({
  provider: new InAppNotificationProvider(new InMemoryNotificationRepository()),
  notification: baseNotification(),
}));

describeNotificationProviderContract('TelegramNotificationAdapter (DEMO)', () => ({
  provider: new TelegramNotificationAdapter(
    new TelegramModule({ mode: 'DEMO', attempts: new InMemoryTelegramAttempts() }),
  ),
  notification: baseNotification({
    channel: 'TELEGRAM',
    metadata: { telegramChatId: '555777' },
  }),
}));

describe('InAppNotificationProvider', () => {
  it('персистит уведомление и попытку доставки через порт репозитория', async () => {
    const repository = new InMemoryNotificationRepository();
    const provider = new InAppNotificationProvider(repository);

    const outcome = await provider.send(baseNotification());

    expect(outcome.status).toBe('SENT');
    expect(repository.notifications).toHaveLength(1);
    expect(repository.notifications[0]).toMatchObject({
      userId: 'user-1',
      orderId: 'order-1',
      channel: 'IN_APP',
      status: 'SENT',
      dedupeKey: 'order:order-1:ORDER_PLACED',
    });
    expect(repository.attempts).toHaveLength(1);
    expect(repository.attempts[0]).toMatchObject({ attemptNo: 1, status: 'SENT' });
  });

  it('дедупликация: повторный dedupeKey не создаёт дубликат уведомления', async () => {
    const repository = new InMemoryNotificationRepository();
    const provider = new InAppNotificationProvider(repository);

    const first = await provider.send(baseNotification());
    const second = await provider.send(baseNotification());

    expect(second.deduplicated).toBe(true);
    expect(second.attemptNo).toBe(0);
    expect(second.providerMessageId).toBe(first.providerMessageId);
    expect(repository.notifications).toHaveLength(1);
    expect(repository.attempts).toHaveLength(1);
  });

  it('разные события одного заказа — разные уведомления', async () => {
    const repository = new InMemoryNotificationRepository();
    const provider = new InAppNotificationProvider(repository);

    await provider.send(baseNotification());
    await provider.send(
      baseNotification({ dedupeKey: 'order:order-1:ORDER_CONFIRMED', title: 'Заказ подтверждён' }),
    );

    expect(repository.notifications).toHaveLength(2);
  });

  it('валидация: пустой получатель или заголовок → исключение', async () => {
    const provider = new InAppNotificationProvider(new InMemoryNotificationRepository());

    await expect(provider.send(baseNotification({ recipientId: ' ' }))).rejects.toThrow(
      'Получатель и заголовок уведомления обязательны',
    );
  });
});

describe('NotificationService', () => {
  it('русские уведомления по событиям заказа во все запрошенные каналы', async () => {
    const repository = new InMemoryNotificationRepository();
    const service = new NotificationService([
      new InAppNotificationProvider(repository),
      new TelegramNotificationAdapter(
        new TelegramModule({ mode: 'DEMO', attempts: new InMemoryTelegramAttempts() }),
      ),
    ]);

    const outcomes = await service.notifyOrderEvent({
      orderId: 'order-9',
      recipientId: 'user-9',
      channels: ['IN_APP', 'TELEGRAM'],
      eventType: 'ORDER_PLACED',
      context: { orderNumber: 'A-9', totalMinor: 177_000 },
      channelMetadata: { TELEGRAM: { telegramChatId: '999' } },
    });

    expect(outcomes).toHaveLength(2);
    expect(outcomes.every((o) => o.status === 'SENT')).toBe(true);
    const stored = repository.notifications[0];
    expect(stored?.title).toBe('Заказ оформлен');
    expect(stored?.body).toContain('Заказ №A-9 успешно оформлен');
    expect(stored?.body).toMatch(/1\s770/);
  });

  it('смена провайдера канала не требует изменения сервиса', async () => {
    const attempts = new InMemoryTelegramAttempts();
    const service = new NotificationService([
      new TelegramNotificationAdapter(
        new TelegramModule({ mode: 'DEMO', attempts }),
      ),
    ]);

    const outcomes = await service.notifyOrderEvent({
      orderId: 'order-10',
      recipientId: 'user-10',
      channels: ['TELEGRAM'],
      eventType: 'ORDER_COMPLETED',
      context: { orderNumber: 'A-10' },
      channelMetadata: { TELEGRAM: { telegramChatId: '31337' } },
    });

    expect(outcomes[0]?.status).toBe('SENT');
    expect(attempts.records[0]?.text).toContain('Заказ завершён');
  });

  it('отсутствующий канал → доменная ошибка PROVIDER_NOT_FOUND', async () => {
    const service = new NotificationService([]);

    await expect(service.send(baseNotification({ channel: 'SMS' }))).rejects.toThrow(
      'Провайдер для канала «SMS» не зарегистрирован',
    );
  });
});
