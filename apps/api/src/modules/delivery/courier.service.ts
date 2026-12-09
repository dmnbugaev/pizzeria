import { Injectable } from '@nestjs/common';
import type { AuthUser } from '@anime-pizza/contracts';
import { DomainError } from '../../common/domain-error.js';
import { PrismaService } from '../../infrastructure/prisma/prisma.service.js';

@Injectable()
export class CourierService {
  constructor(private readonly prisma: PrismaService) {}
  async deliveries(user: AuthUser) {
    const deliveries = await this.prisma.delivery.findMany({
      where: { courierId: user.id, status: { in: ['ASSIGNED', 'IN_TRANSIT'] } },
      include: { order: { include: { payment: true, items: true } }, address: true, zone: true },
      orderBy: { createdAt: 'asc' },
    });
    // Allowlist-ответ: без payment.idempotencyKey, operationKey и прочих
    // внутренних полей сырых Prisma-моделей.
    return deliveries.map((delivery) => ({
      id: delivery.id,
      orderId: delivery.orderId,
      status: delivery.status,
      addressSnapshot: delivery.addressSnapshot,
      recipientNameSnapshot: delivery.recipientNameSnapshot,
      recipientPhoneSnapshot: delivery.recipientPhoneSnapshot,
      address: { comment: delivery.address.comment },
      zone: { id: delivery.zone.id, code: delivery.zone.code, name: delivery.zone.name },
      order: {
        id: delivery.order.id,
        number: delivery.order.number,
        status: delivery.order.status,
        version: delivery.order.version,
        total: delivery.order.total,
        paymentMethod: delivery.order.paymentMethod,
        paymentStatus: delivery.order.payment?.status ?? 'PENDING',
        itemsCount: delivery.order.items.reduce((sum, item) => sum + item.quantity, 0),
      },
    }));
  }
  /**
   * Гарантирует, что доставка из path-параметра закреплена за курьером
   * и соответствует orderId из тела запроса. Иначе завершение чужого
   * заказа через несвой deliveryId было бы возможно.
   */
  async assertDeliveryMatchesOrder(user: AuthUser, deliveryId: string, orderId: string) {
    const delivery = await this.prisma.delivery.findFirst({
      where: { id: deliveryId, courierId: user.id },
    });
    if (!delivery) throw new DomainError('ACCESS_DENIED');
    if (delivery.orderId !== orderId) {
      throw new DomainError(
        'RESOURCE_CONFLICT',
        'Доставка из пути запроса не соответствует заказу из тела запроса.',
      );
    }
    return delivery;
  }
  async confirmFeasibility(user: AuthUser, deliveryId: string) {
    const delivery = await this.prisma.delivery.findFirst({ where: { id: deliveryId, courierId: user.id }, include: { order: true } });
    if (!delivery || delivery.order.status !== 'DELIVERING') throw new DomainError('ACCESS_DENIED');
    await this.prisma.delivery.update({ where: { id: delivery.id }, data: { status: 'IN_TRANSIT', version: { increment: 1 } } });
    return { id: delivery.id, status: 'IN_TRANSIT' };
  }
  async fail(user: AuthUser, deliveryId: string, reason: string) {
    return this.prisma.$transaction(async (transaction) => {
      const delivery = await transaction.delivery.findFirst({ where: { id: deliveryId, courierId: user.id }, include: { order: { include: { payment: true } } } });
      if (!delivery || !['DELIVERING', 'READY'].includes(delivery.order.status)) throw new DomainError('ACCESS_DENIED');
      const updated = await transaction.order.updateMany({
        where: { id: delivery.orderId, version: delivery.order.version },
        data: { status: 'CANCELLED', cancelledAt: new Date(), version: { increment: 1 } },
      });
      if (updated.count !== 1) throw new DomainError('RESOURCE_CONFLICT');
      await transaction.delivery.update({ where: { id: delivery.id }, data: { status: 'FAILED', version: { increment: 1 } } });
      if (delivery.order.payment?.status === 'PAID') {
        await transaction.payment.update({ where: { id: delivery.order.payment.id }, data: { status: 'REFUND_PENDING' } });
        await transaction.refund.create({ data: {
          paymentId: delivery.order.payment.id, amount: delivery.order.payment.amount,
          reason, status: 'PENDING', requestedById: user.id, idempotencyKey: `delivery-failed:${delivery.orderId}`,
        } });
      }
      await transaction.orderStatusHistory.create({ data: {
        orderId: delivery.orderId, fromStatus: delivery.order.status, toStatus: 'CANCELLED',
        changedById: user.id, actorRole: 'COURIER', processEventId: 'delivery.failed', reason,
      } });
      await transaction.notification.create({ data: {
        userId: delivery.order.customerId, orderId: delivery.orderId, channel: 'IN_APP', status: 'SENT',
        dedupeKey: `order:${delivery.orderId}:ORDER_CANCELLED`, title: 'Доставка не состоялась',
        body: 'Заказ отменён. Если он был оплачен, администратор выполнит возврат средств.',
      } });
      await transaction.outboxEvent.create({ data: {
        aggregateType: 'Order', aggregateId: delivery.orderId, eventType: 'OrderCancelled',
        payload: { orderId: delivery.orderId, reason: 'DELIVERY_FAILED', status: 'CANCELLED' },
      } });
      return { orderId: delivery.orderId, status: 'CANCELLED' };
    });
  }
}
