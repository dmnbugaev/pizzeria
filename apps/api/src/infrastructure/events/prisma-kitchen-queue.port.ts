import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
  KitchenQueueItem,
  KitchenQueuePort,
} from '../../modules/business-processes/application/events/observer-ports.js';

/**
 * Production-адаптер KitchenQueuePort поверх `KitchenTask`.
 * Идемпотентность: активная задача по заказу создаётся один раз —
 * повторные события CONFIRMED не дублируют постановку в очередь кухни.
 */
@Injectable()
export class PrismaKitchenQueue implements KitchenQueuePort {
  constructor(private readonly prisma: PrismaService) {}

  async enqueue(item: KitchenQueueItem): Promise<void> {
    const existing = await this.prisma.kitchenTask.findFirst({
      where: { orderId: item.orderId, status: { in: ['PENDING', 'IN_PROGRESS', 'PAUSED'] } },
    });
    if (existing) {
      return; // no-op: заказ уже в очереди кухни
    }
    const sequence =
      (await this.prisma.kitchenTask.count({ where: { orderId: item.orderId } })) + 1;
    await this.prisma.kitchenTask.create({
      data: {
        orderId: item.orderId,
        sequence,
        status: 'PENDING',
        notes: `Заказ ${item.orderNumber}: постановка в очередь по событию`,
      },
    });
  }
}
