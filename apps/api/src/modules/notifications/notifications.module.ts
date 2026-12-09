import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuthModule } from '../auth/auth.module.js';
import { NotificationsController } from './notifications.controller.js';
import { NotificationsService } from './notifications.service.js';
import { NotificationService } from './notification.service.js';
import { InAppNotificationProvider } from './in-app-notification.provider.js';
import { PrismaNotificationRepository } from './prisma-notification.repository.js';
import {
  createTelegramProvider,
  PrismaTelegramAttemptStore,
  PrismaTelegramChatIdResolver,
} from './telegram-notification.provider.js';
import type { Environment } from '../../config/environment.js';

@Module({
  imports: [AuthModule],
  controllers: [NotificationsController],
  providers: [
    NotificationsService,
    PrismaNotificationRepository,
    PrismaTelegramAttemptStore,
    PrismaTelegramChatIdResolver,
    {
      provide: InAppNotificationProvider,
      inject: [PrismaNotificationRepository],
      useFactory: (repository: PrismaNotificationRepository) => new InAppNotificationProvider(repository),
    },
    {
      provide: 'TELEGRAM_NOTIFICATION_PROVIDER',
      inject: [ConfigService, PrismaNotificationRepository, PrismaTelegramAttemptStore, PrismaTelegramChatIdResolver],
      useFactory: createTelegramProvider,
    },
    {
      provide: NotificationService,
      inject: [PrismaNotificationRepository, InAppNotificationProvider, 'TELEGRAM_NOTIFICATION_PROVIDER'],
      useFactory: (
        repository: PrismaNotificationRepository,
        inApp: InAppNotificationProvider,
        telegram: ReturnType<typeof createTelegramProvider>,
      ) => new NotificationService([inApp, telegram]),
    },
  ],
  exports: [NotificationsService, NotificationService, PrismaNotificationRepository],
})
export class NotificationsModule {}
