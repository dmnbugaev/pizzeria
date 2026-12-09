import type {
  DeliveryOutcome,
  NotificationProvider,
  OutgoingNotification,
} from './domain/notification-provider.port.js';
import type { NotificationRepositoryPort } from './domain/notification-repository.port.js';

export class NotificationValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NotificationValidationError';
  }
}

/**
 * In-app провайдер уведомлений: «доставка» — это сохранение уведомления
 * и попытки доставки через NotificationRepositoryPort (витрина уведомлений
 * в личном кабинете). Внешние сетевые вызовы отсутствуют.
 *
 * Дедупликация: повторная отправка с тем же (recipientId, dedupeKey)
 * возвращает прежний результат без создания дубликата.
 */
export class InAppNotificationProvider implements NotificationProvider {
  readonly channel = 'IN_APP' as const;

  constructor(private readonly repository: NotificationRepositoryPort) {}

  async send(notification: OutgoingNotification): Promise<DeliveryOutcome> {
    if (!notification.recipientId.trim() || !notification.title.trim()) {
      throw new NotificationValidationError(
        'Получатель и заголовок уведомления обязательны',
      );
    }

    const existing = await this.repository.findByDedupeKey(
      notification.recipientId,
      notification.dedupeKey,
    );
    if (existing) {
      return {
        status: 'SENT',
        providerMessageId: existing.id,
        attemptNo: 0,
        deduplicated: true,
      };
    }

    const stored = await this.repository.createNotification({
      userId: notification.recipientId,
      ...(notification.orderId !== undefined ? { orderId: notification.orderId } : {}),
      channel: this.channel,
      title: notification.title,
      body: notification.body,
      dedupeKey: notification.dedupeKey,
    });

    const attemptNo = await this.repository.nextAttemptNo(stored.id);
    await this.repository.recordAttempt({
      notificationId: stored.id,
      attemptNo,
      status: 'SENT',
      providerMessageId: stored.id,
    });
    await this.repository.updateStatus(stored.id, 'SENT');

    return { status: 'SENT', providerMessageId: stored.id, attemptNo };
  }
}
