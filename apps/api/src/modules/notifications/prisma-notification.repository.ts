import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../infrastructure/prisma/prisma.service.js';
import type {
  DeliveryAttemptRecord,
  NewNotificationRecord,
  NotificationRepositoryPort,
  StoredNotification,
  StoredNotificationStatus,
} from './domain/notification-repository.port.js';

@Injectable()
export class PrismaNotificationRepository implements NotificationRepositoryPort {
  constructor(private readonly prisma: PrismaService) {}
  async findByDedupeKey(userId: string, dedupeKey: string): Promise<StoredNotification | null> {
    const notification = await this.prisma.notification.findUnique({ where: { userId_dedupeKey: { userId, dedupeKey } } });
    return notification ? { ...notification, dedupeKey: notification.dedupeKey ?? dedupeKey } : null;
  }
  async createNotification(record: NewNotificationRecord): Promise<StoredNotification> {
    const notification = await this.prisma.notification.create({ data: {
      userId: record.userId, orderId: record.orderId ?? null, channel: record.channel,
      title: record.title, body: record.body, dedupeKey: record.dedupeKey, status: 'PENDING',
    } });
    return { ...notification, dedupeKey: notification.dedupeKey ?? record.dedupeKey };
  }
  async hasOrderEvent(orderId: string, eventType: string): Promise<boolean> {
    return await this.prisma.notification.count({
      where: { orderId, dedupeKey: { startsWith: `order:${orderId}:${eventType}` } },
    }) > 0;
  }

  async nextAttemptNo(notificationId: string): Promise<number> {
    return await this.prisma.notificationDeliveryAttempt.count({ where: { notificationId } }) + 1;
  }
  async recordAttempt(record: DeliveryAttemptRecord): Promise<void> {
    await this.prisma.notificationDeliveryAttempt.create({ data: {
      notificationId: record.notificationId, attemptNo: record.attemptNo, status: record.status,
      providerMessageId: record.providerMessageId ?? null, errorMessage: record.errorMessage ?? null,
    } });
  }
  async updateStatus(notificationId: string, status: StoredNotificationStatus): Promise<void> {
    await this.prisma.notification.update({ where: { id: notificationId }, data: { status } });
  }
}
