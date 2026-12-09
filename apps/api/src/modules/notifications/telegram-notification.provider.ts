import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Environment } from '../../config/environment.js';
import { PrismaService } from '../../infrastructure/prisma/prisma.service.js';
import { TelegramModule } from '../integrations/telegram/telegram.module.js';
import { TelegramNotificationAdapter, type TelegramChatIdResolver } from '../integrations/telegram/telegram-notification.adapter.js';
import type { TelegramAttemptPort, TelegramAttemptRecord } from '../integrations/telegram/telegram.types.js';
import type { DeliveryOutcome, NotificationProvider, OutgoingNotification } from './domain/notification-provider.port.js';
import { PrismaNotificationRepository } from './prisma-notification.repository.js';

@Injectable()
export class PrismaTelegramChatIdResolver implements TelegramChatIdResolver {
  constructor(private readonly prisma: PrismaService) {}
  async resolveChatId(userId: string): Promise<string | null> {
    const profile = await this.prisma.customerProfile.findUnique({ where: { userId } });
    return profile?.telegramChatId ?? null;
  }
}

@Injectable()
export class PrismaTelegramAttemptStore implements TelegramAttemptPort {
  constructor(private readonly prisma: PrismaService) {}
  async record(attempt: TelegramAttemptRecord): Promise<void> {
    await this.prisma.auditLog.create({ data: {
      action: 'TELEGRAM_NOTIFICATION_ATTEMPT', entityType: 'Notification',
      entityId: createHash('sha256').update(attempt.chatId).digest('hex'),
      after: {
        mode: attempt.mode, ok: attempt.ok, messageId: attempt.messageId ?? null,
        errorCode: attempt.errorCode ?? null,
      },
    } });
  }
}

export class PersistentTelegramNotificationProvider implements NotificationProvider {
  readonly channel = 'TELEGRAM' as const;
  constructor(
    private readonly adapter: TelegramNotificationAdapter,
    private readonly repository: PrismaNotificationRepository,
  ) {}
  async send(notification: OutgoingNotification): Promise<DeliveryOutcome> {
    const existing = await this.repository.findByDedupeKey(notification.recipientId, notification.dedupeKey);
    if (existing) return { status: 'SENT', providerMessageId: existing.id, attemptNo: 0, deduplicated: true };
    const stored = await this.repository.createNotification({
      userId: notification.recipientId,
      ...(notification.orderId !== undefined ? { orderId: notification.orderId } : {}),
      channel: 'TELEGRAM', title: notification.title, body: notification.body,
      dedupeKey: notification.dedupeKey,
    });
    const result = await this.adapter.send(notification);
    const attemptNo = await this.repository.nextAttemptNo(stored.id);
    await this.repository.recordAttempt({
      notificationId: stored.id, attemptNo,
      status: result.status === 'SENT' ? 'SENT' : 'FAILED',
      ...(result.providerMessageId !== undefined ? { providerMessageId: result.providerMessageId } : {}),
      ...(result.errorMessage !== undefined ? { errorMessage: result.errorMessage } : {}),
    });
    await this.repository.updateStatus(stored.id, result.status === 'SENT' ? 'SENT' : 'FAILED');
    return { ...result, providerMessageId: result.providerMessageId ?? stored.id, attemptNo };
  }
}

export function createTelegramProvider(
  config: ConfigService<Environment, true>,
  repository: PrismaNotificationRepository,
  attempts: PrismaTelegramAttemptStore,
  chatResolver: PrismaTelegramChatIdResolver,
): PersistentTelegramNotificationProvider {
  const mode = config.get('TELEGRAM_MODE', { infer: true });
  const botToken = config.get('TELEGRAM_BOT_TOKEN', { infer: true });
  const telegram = new TelegramModule({
    mode, attempts, ...(mode === 'LIVE' && botToken ? { botToken, fetchFn: fetch } : {}),
  });
  return new PersistentTelegramNotificationProvider(
    new TelegramNotificationAdapter(telegram, chatResolver), repository,
  );
}
