import type { NotificationChannelType } from './notification-provider.port.js';

/**
 * Порт персистентности уведомлений. Соответствует моделям Prisma
 * `Notification` и `NotificationDeliveryAttempt`; production-реализация
 * — Prisma-адаптер (см. handoff: требуется колонка dedupeKey).
 */

export type StoredNotificationStatus = 'PENDING' | 'SENDING' | 'SENT' | 'FAILED' | 'READ';

export interface StoredNotification {
  readonly id: string;
  readonly userId: string;
  readonly orderId: string | null;
  readonly channel: NotificationChannelType;
  readonly title: string;
  readonly body: string;
  readonly dedupeKey: string;
  readonly status: StoredNotificationStatus;
  readonly createdAt: Date;
}

export interface NewNotificationRecord {
  readonly userId: string;
  readonly orderId?: string;
  readonly channel: NotificationChannelType;
  readonly title: string;
  readonly body: string;
  readonly dedupeKey: string;
}

export type DeliveryAttemptStatus = 'SENT' | 'FAILED';

export interface DeliveryAttemptRecord {
  readonly notificationId: string;
  readonly attemptNo: number;
  readonly status: DeliveryAttemptStatus;
  readonly providerMessageId?: string;
  readonly errorMessage?: string;
}

export interface NotificationRepositoryPort {
  findByDedupeKey(userId: string, dedupeKey: string): Promise<StoredNotification | null>;
  createNotification(record: NewNotificationRecord): Promise<StoredNotification>;
  nextAttemptNo(notificationId: string): Promise<number>;
  recordAttempt(record: DeliveryAttemptRecord): Promise<void>;
  updateStatus(notificationId: string, status: StoredNotificationStatus): Promise<void>;
  hasOrderEvent?(orderId: string, eventType: string): Promise<boolean>;
}
