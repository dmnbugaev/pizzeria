import { Injectable } from '@nestjs/common';
import { OrderStatusSchema } from '@anime-pizza/contracts';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
  OrderHistoryEntry,
  OrderHistoryPort,
} from '../../modules/business-processes/application/events/observer-ports.js';

/**
 * Production-адаптер OrderHistoryPort поверх `OrderStatusHistory`.
 *
 * Идемпотентность без дублирования: транзакционный код (orders/payments/
 * delivery) уже пишет историю в момент перехода, поэтому append — no-op,
 * если запись (orderId, toStatus) уже существует. Повторные прогоны
 * outbox-процессора не создают дубликатов.
 */
@Injectable()
export class PrismaOrderHistory implements OrderHistoryPort {
  constructor(private readonly prisma: PrismaService) {}

  async append(entry: OrderHistoryEntry): Promise<void> {
    const toStatus = OrderStatusSchema.safeParse(entry.toStatus);
    if (!toStatus.success) {
      return; // неизвестный статус — не пишем мусор в историю
    }
    const existing = await this.prisma.orderStatusHistory.findFirst({
      where: { orderId: entry.orderId, toStatus: toStatus.data },
    });
    if (existing) {
      return; // no-op: переход уже зафиксирован транзакционным кодом
    }
    const fromStatus = entry.fromStatus
      ? OrderStatusSchema.safeParse(entry.fromStatus)
      : null;
    await this.prisma.orderStatusHistory.create({
      data: {
        orderId: entry.orderId,
        fromStatus: fromStatus?.success ? fromStatus.data : null,
        toStatus: toStatus.data,
        ...(entry.changedById !== undefined ? { changedById: entry.changedById } : {}),
        ...(entry.reason !== undefined ? { reason: entry.reason } : {}),
      },
    });
  }
}
