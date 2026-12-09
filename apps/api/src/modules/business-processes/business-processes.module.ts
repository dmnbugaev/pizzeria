import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { OrdersModule } from '../orders/orders.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { NotificationService } from '../notifications/notification.service.js';
import { PrismaNotificationRepository } from '../notifications/prisma-notification.repository.js';
import { BusinessProcessesController } from './business-processes.controller.js';
import { BusinessProcessesService } from './business-processes.service.js';
import { createDomainEventPipeline } from './application/event-pipeline.js';
import { DomainEventDispatcher } from './application/events/event-dispatcher.js';
import { ProcessExecutionRecorder } from './application/process-execution-recorder.js';
import { PrismaProcessedEventInbox } from '../../infrastructure/events/prisma-processed-event.inbox.js';
import { PrismaOrderHistory } from '../../infrastructure/events/prisma-order-history.port.js';
import { PrismaKitchenQueue } from '../../infrastructure/events/prisma-kitchen-queue.port.js';
import { PrismaAnalytics } from '../../infrastructure/events/prisma-analytics.port.js';
import { PrismaProcessExecutionStore } from '../../infrastructure/process/prisma-process-execution.port.js';

@Module({
  imports: [AuthModule, OrdersModule, NotificationsModule],
  controllers: [BusinessProcessesController],
  providers: [
    BusinessProcessesService,
    PrismaProcessedEventInbox,
    PrismaOrderHistory,
    PrismaKitchenQueue,
    PrismaAnalytics,
    PrismaProcessExecutionStore,
    {
      provide: DomainEventDispatcher,
      useFactory: (
        inbox: PrismaProcessedEventInbox,
        notifications: NotificationService,
        notificationRepository: PrismaNotificationRepository,
        analytics: PrismaAnalytics,
        orderHistory: PrismaOrderHistory,
        kitchenQueue: PrismaKitchenQueue,
      ) =>
        createDomainEventPipeline({ inbox, notifications, notificationRepository, analytics, orderHistory, kitchenQueue }),
      inject: [
        PrismaProcessedEventInbox,
        NotificationService,
        PrismaNotificationRepository,
        PrismaAnalytics,
        PrismaOrderHistory,
        PrismaKitchenQueue,
      ],
    },
    {
      provide: ProcessExecutionRecorder,
      useFactory: (store: PrismaProcessExecutionStore) => new ProcessExecutionRecorder(store),
      inject: [PrismaProcessExecutionStore],
    },
  ],
  exports: [DomainEventDispatcher, ProcessExecutionRecorder, BusinessProcessesService],
})
export class BusinessProcessesModule {}
