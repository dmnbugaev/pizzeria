import { Injectable } from '@nestjs/common';
import { DomainError } from '../../common/domain-error.js';
import { PrismaService } from '../../infrastructure/prisma/prisma.service.js';
import { OrderOperationsService } from '../orders/application/order-operations.service.js';
import type { AuthUser, OrderStatus } from '@anime-pizza/contracts';

@Injectable()
export class KitchenService {
  constructor(private readonly prisma: PrismaService, private readonly operations: OrderOperationsService) {}

  async queue() {
    const orders = await this.orders();
    return orders.map((order) => ({
      orderId: order.id, number: order.number, status: order.status, version: order.version,
      items: order.items.flatMap((item) => this.kitchenItems(item, order.calculationSnapshot)),
      createdAt: order.placedAt,
      allowedTransitions: this.allowedTransitions(order.status),
    }));
  }

  private kitchenItems(item: any, calculation: any) {
    if (item.kindSnapshot === 'COMBO') {
      const snapshot = (calculation?.input ?? []).find((entry: any) => entry.productId === item.productId);
      const tasks = snapshot?.composition?.kitchenTasks ?? [];
      if (tasks.length) return tasks.map((task: any) => ({
        name: task.productName, quantity: task.quantity * item.quantity,
        note: task.instructions,
      }));
    }
    return [{
      name: item.nameSnapshot, quantity: item.quantity,
      note: item.ingredients.map((ingredient: any) => `${ingredient.action === 'REMOVED' ? 'Без' : 'Добавить'}: ${ingredient.nameSnapshot}`).join(', ') || null,
    }];
  }

  transition(user: AuthUser, orderId: string, toStatus: OrderStatus, version: number) {
    const action = toStatus === 'COOKING' ? 'START_COOKING'
      : toStatus === 'QUALITY_CHECK' ? 'COMPLETE_COOKING'
        : toStatus === 'PACKAGING' ? 'QUALITY_PASSED' : toStatus === 'READY' ? 'MARK_READY' : null;
    if (toStatus === 'COOKING') {
      return this.prisma.order.findUnique({ where: { id: orderId } }).then((order) => {
        if (order?.status === 'QUALITY_CHECK') {
          return this.operations.execute(user, orderId, 'QUALITY_FAILED', version, { reason: 'Повторное приготовление по результатам проверки качества.' });
        }
        return this.operations.execute(user, orderId, 'START_COOKING', version);
      });
    }
    if (!action) throw new DomainError('INVALID_ORDER_TRANSITION');
    return this.operations.execute(user, orderId, action, version);
  }

  private allowedTransitions(status: OrderStatus): OrderStatus[] {
    if (status === 'CONFIRMED') return ['COOKING'];
    if (status === 'COOKING') return ['QUALITY_CHECK'];
    if (status === 'QUALITY_CHECK') return ['COOKING', 'PACKAGING'];
    if (status === 'PACKAGING') return ['READY'];
    return [];
  }
  async orders() {
    return this.prisma.order.findMany({
      where: { status: { in: ['CONFIRMED', 'COOKING', 'QUALITY_CHECK', 'REQUIRES_RESOLUTION', 'PACKAGING', 'READY'] } },
      include: {
        items: { include: { ingredients: true } }, kitchenTasks: true,
        qualityChecks: { orderBy: { createdAt: 'desc' } }, problems: true,
        timePredictions: { orderBy: { createdAt: 'desc' }, take: 1 },
        calculationSnapshot: true,
      },
      orderBy: { placedAt: 'asc' },
    });
  }
  async accept(orderId: string, userId: string) {
    const order = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!order) throw new DomainError('NOT_FOUND', 'Заказ не найден.');
    if (!['CONFIRMED', 'COOKING'].includes(order.status)) throw new DomainError('INVALID_ORDER_TRANSITION');
    const existing = await this.prisma.kitchenTask.findFirst({ where: { orderId }, orderBy: { sequence: 'asc' } });
    if (existing) return existing;
    return this.prisma.kitchenTask.create({ data: { orderId, assignedToId: userId, notes: 'Заказ принят в работу.' } });
  }
  resources() { return this.prisma.kitchenResource.findMany({ include: { tasks: { where: { status: { in: ['PENDING', 'IN_PROGRESS'] } } } } }); }
  async package(orderId: string) {
    const order = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!order) throw new DomainError('NOT_FOUND', 'Заказ не найден.');
    if (order.status !== 'PACKAGING') throw new DomainError('INVALID_ORDER_TRANSITION', 'Сначала завершите проверку качества.');
    const task = await this.prisma.kitchenTask.findFirst({ where: { orderId }, orderBy: { sequence: 'desc' } });
    if (task) {
      await this.prisma.kitchenTask.update({ where: { id: task.id }, data: { status: 'COMPLETED', completedAt: new Date(), notes: 'Заказ упакован.', version: { increment: 1 } } });
    } else {
      await this.prisma.kitchenTask.create({ data: { orderId, status: 'COMPLETED', completedAt: new Date(), notes: 'Заказ упакован.' } });
    }
    return { orderId, status: 'PACKAGING', packaged: true };
  }
}
