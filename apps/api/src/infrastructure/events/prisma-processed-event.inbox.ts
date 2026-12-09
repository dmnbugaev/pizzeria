import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import type { InboxPort } from '../../modules/business-processes/application/events/observer-ports.js';

/**
 * Production-адаптер InboxPort поверх таблицы `processed_events`
 * (уникальный индекс (eventId, handlerName)): каждый обработчик
 * выполняет событие не более одного раза, включая повторные запуски
 * outbox-процессора после сбоев.
 */
@Injectable()
export class PrismaProcessedEventInbox implements InboxPort {
  constructor(private readonly prisma: PrismaService) {}

  async hasProcessed(eventId: string, handlerName: string): Promise<boolean> {
    const found = await this.prisma.processedEvent.findUnique({
      where: { eventId_handlerName: { eventId, handlerName } },
    });
    return found !== null;
  }

  async markProcessed(eventId: string, handlerName: string): Promise<void> {
    try {
      await this.prisma.processedEvent.create({ data: { eventId, handlerName } });
    } catch (error) {
      // Гонка двух воркеров: запись уже создана — идемпотентно игнорируем.
      if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')) {
        throw error;
      }
    }
  }

  async markFailed(eventId: string, handlerName: string, errorMessage: string): Promise<void> {
    await this.prisma.auditLog.create({
      data: {
        action: 'EVENT_HANDLER_FAILED',
        entityType: 'OutboxEvent',
        entityId: eventId,
        after: { handlerName, errorMessage },
      },
    });
  }
}
