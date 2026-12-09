import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
  AnalyticsPort,
  AnalyticsTrackCommand,
} from '../../modules/business-processes/application/events/observer-ports.js';

/**
 * Production-адаптер AnalyticsPort: события аналитики сохраняются
 * в `AuditLog` (внешняя аналитическая система в учебном проекте
 * отсутствует; порт позволяет заменить реализацию без изменения
 * наблюдателей).
 */
@Injectable()
export class PrismaAnalytics implements AnalyticsPort {
  constructor(private readonly prisma: PrismaService) {}

  async track(command: AnalyticsTrackCommand): Promise<void> {
    await this.prisma.auditLog.create({
      data: {
        action: command.eventName,
        entityType: 'Order',
        entityId: command.orderId,
        after: { ...command.properties },
      },
    });
  }
}
