import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
  OrderRoutingView,
  OutboxRecordView,
  OutboxStorePort,
} from '../../modules/realtime/outbox/outbox-store.port.js';

const MAX_ERROR_LENGTH = 500;

/**
 * Production-адаптер OutboxStorePort поверх Prisma `OutboxEvent`.
 *
 * Claim без изменения схемы: атомарный UPDATE ... WHERE status='PENDING'
 * AND availableAt<=now с переносом availableAt в будущее (lease) и
 * attempts+1. Параллельные воркеры получают непересекающиеся записи;
 * при падении воркера lease истекает, и событие снова становится
 * доступным — обработка восстанавливается без потерь.
 */
@Injectable()
export class PrismaOutboxStore implements OutboxStorePort {
  constructor(private readonly prisma: PrismaService) {}

  async claimPendingBatch(input: {
    now: Date;
    leaseUntil: Date;
    limit: number;
  }): Promise<OutboxRecordView[]> {
    const candidates = await this.prisma.outboxEvent.findMany({
      where: { status: 'PENDING', availableAt: { lte: input.now } },
      orderBy: { createdAt: 'asc' },
      take: input.limit,
    });
    const claimed: OutboxRecordView[] = [];
    for (const candidate of candidates) {
      const result = await this.prisma.outboxEvent.updateMany({
        where: { id: candidate.id, status: 'PENDING', availableAt: { lte: input.now } },
        data: { availableAt: input.leaseUntil, attempts: { increment: 1 } },
      });
      if (result.count === 1) {
        claimed.push({ ...candidate, attempts: candidate.attempts + 1 });
      }
    }
    return claimed;
  }

  async markPublished(id: string, publishedAt: Date): Promise<boolean> {
    const result = await this.prisma.outboxEvent.updateMany({
      where: { id, status: 'PENDING' },
      data: { status: 'PUBLISHED', publishedAt },
    });
    return result.count === 1;
  }

  async rescheduleForRetry(id: string, errorMessage: string, availableAt: Date): Promise<void> {
    await this.prisma.outboxEvent.updateMany({
      where: { id, status: 'PENDING' },
      data: { lastError: errorMessage.slice(0, MAX_ERROR_LENGTH), availableAt },
    });
  }

  async loadOrderRouting(
    aggregateType: string,
    aggregateId: string,
  ): Promise<OrderRoutingView | null> {
    if (aggregateType !== 'Order') {
      return null;
    }
    const order = await this.prisma.order.findUnique({
      where: { id: aggregateId },
      include: { delivery: true },
    });
    if (!order) {
      return null;
    }
    return {
      orderId: order.id,
      orderNumber: order.number,
      customerId: order.customerId,
      courierId: order.delivery?.courierId ?? null,
      totalMinor: order.total,
      status: order.status,
    };
  }
}
