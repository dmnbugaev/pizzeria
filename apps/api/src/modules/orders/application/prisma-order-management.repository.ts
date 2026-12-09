import { Injectable } from '@nestjs/common';
import { DomainError } from '../../../common/domain-error.js';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import type { OrderAction, OrderContextSnapshot, OrderRole, OrderTransition } from '../domain/index.js';
import { OrderContext } from '../domain/index.js';
import type { OrderAccessView, OrderManagementRepository } from './order-management.service.js';

@Injectable()
export class PrismaOrderManagementRepository implements OrderManagementRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findAccessView(orderId: string): Promise<OrderAccessView | null> {
    const order = await this.prisma.order.findUnique({ where: { id: orderId }, include: { payment: true, delivery: true } });
    return order ? {
      snapshot: this.toSnapshot(order), customerId: order.customerId, assignedCourierId: order.delivery?.courierId ?? null,
    } : null;
  }

  async getSnapshot(orderId: string): Promise<OrderContextSnapshot | null> {
    const order = await this.prisma.order.findUnique({ where: { id: orderId }, include: { payment: true } });
    return order ? this.toSnapshot(order) : null;
  }

  async saveTransition(snapshot: OrderContextSnapshot, transition: OrderTransition, expectedVersion: number, actorRole?: import('@anime-pizza/contracts').Role): Promise<void> {
    await this.prisma.$transaction(async (transaction) => {
      const order = await transaction.order.findUnique({ where: { id: snapshot.orderId }, include: { payment: true, delivery: true } });
      if (!order) throw new DomainError('NOT_FOUND', 'Заказ не найден.');
      const currentContext = OrderContext.restore({
        orderId: order.id, status: order.status,
        paymentStatus: this.mapPaymentStatus(order.payment?.status),
        fulfillmentType: order.fulfillmentMethod, version: order.version,
      });
      const verified = currentContext.execute(transition.action, {
        actor: { id: transition.actorId, roles: [(actorRole ?? this.actorRole(transition.action)) as OrderRole] },
        ...(transition.reason !== undefined ? { reason: transition.reason } : {}),
        metadata: transition.metadata,
      });
      if (verified.to !== transition.to || verified.version !== transition.version) {
        throw new DomainError('RESOURCE_CONFLICT');
      }
      const updated = await transaction.order.updateMany({
        where: { id: order.id, version: expectedVersion, status: transition.from },
        data: {
          status: transition.to,
          version: { increment: 1 },
          ...(transition.to === 'CONFIRMED' ? { confirmedAt: new Date() } : {}),
          ...(transition.to === 'COMPLETED' ? { completedAt: new Date() } : {}),
          ...(['CANCELLED', 'REJECTED'].includes(transition.to) ? { cancelledAt: new Date() } : {}),
        },
      });
      if (updated.count !== 1) throw new DomainError('RESOURCE_CONFLICT');
      if (transition.action === 'QUALITY_PASSED' || transition.action === 'QUALITY_FAILED') {
        await transaction.qualityCheck.create({ data: {
          orderId: order.id, inspectorId: transition.actorId,
          status: transition.action === 'QUALITY_PASSED' ? 'PASSED' : 'FAILED',
          notes: transition.reason ?? null, checkedAt: new Date(), score: transition.action === 'QUALITY_PASSED' ? 100 : 0,
        } });
      }
      if (transition.action === 'RAISE_ISSUE') {
        await transaction.orderProblem.create({ data: {
          orderId: order.id, type: 'OTHER', description: transition.reason ?? 'Проблема приготовления',
          reportedById: transition.actorId,
        } });
      }
      if (transition.action === 'RESOLVE_ISSUE') {
        await transaction.orderProblem.updateMany({
          where: { orderId: order.id, status: { in: ['OPEN', 'IN_PROGRESS'] } },
          data: { status: 'RESOLVED', resolvedById: transition.actorId, resolution: transition.reason ?? null, resolvedAt: new Date() },
        });
      }
      if (transition.action === 'ASSIGN_COURIER') {
        const courierId = transition.metadata.courierId;
        if (!courierId || !order.delivery) throw new DomainError('INVALID_ORDER_TRANSITION');
        const courier = await transaction.courier.findFirst({ where: { userId: courierId, isActive: true } });
        if (!courier) throw new DomainError('NOT_FOUND', 'Курьер недоступен.');
        const assignment = await transaction.delivery.updateMany({
          where: { id: order.delivery.id, courierId: null },
          data: { courierId, status: 'ASSIGNED', dispatchedAt: new Date(), version: { increment: 1 } },
        });
        if (assignment.count !== 1) throw new DomainError('RESOURCE_CONFLICT', 'Курьер уже назначен.');
      }
      if (transition.action === 'COMPLETE_DELIVERY' && order.delivery) {
        await transaction.delivery.update({ where: { id: order.delivery.id }, data: { status: 'DELIVERED', deliveredAt: new Date(), version: { increment: 1 } } });
      }
      if (['CANCELLED', 'REJECTED'].includes(transition.to) && order.payment?.status === 'PAID') {
        await transaction.payment.update({ where: { id: order.payment.id }, data: { status: 'REFUND_PENDING', version: { increment: 1 } } });
        await transaction.refund.create({ data: {
          paymentId: order.payment.id, amount: order.payment.amount, status: 'PENDING',
          reason: transition.reason ?? 'Отмена заказа', requestedById: transition.actorId,
          idempotencyKey: `${transition.to.toLowerCase()}:${order.id}`,
        } });
      }
      await transaction.orderStatusHistory.create({ data: {
        orderId: order.id, fromStatus: transition.from, toStatus: transition.to,
        changedById: transition.actorId, actorRole: this.actorRole(transition.action),
        processEventId: transition.bpmnEventId, reason: transition.reason ?? null, metadata: transition.metadata,
      } });
      await transaction.auditLog.create({ data: {
        actorId: transition.actorId,
        action: transition.action,
        entityType: 'Order', entityId: order.id,
        before: { status: transition.from, version: expectedVersion },
        after: { status: transition.to, version: transition.version, metadata: transition.metadata },
        requestId: transition.bpmnEventId,
      } });
      const outbox = await transaction.outboxEvent.create({ data: {
        aggregateType: 'Order', aggregateId: order.id, eventType: transition.bpmnEventId,
        payload: { orderId: order.id, from: transition.from, to: transition.to, version: transition.version },
      } });
      await transaction.notification.create({ data: {
        userId: order.customerId, orderId: order.id, channel: 'IN_APP', status: 'SENT',
        dedupeKey: `${this.notificationDedupeKey(order.id, transition.to)}:${outbox.id}`,
        title: this.notificationTitle(transition.to), body: `Статус заказа ${order.number}: ${this.notificationTitle(transition.to)}.`,
      } });
    });
  }

  private toSnapshot(order: any): OrderContextSnapshot {
    return {
      orderId: order.id, status: order.status,
      paymentStatus: this.mapPaymentStatus(order.payment?.status),
      fulfillmentType: order.fulfillmentMethod, version: order.version,
    };
  }

  private mapPaymentStatus(status: string | undefined): OrderContextSnapshot['paymentStatus'] {
    if (status === 'PAID') return 'PAID';
    if (status === 'REFUNDED') return 'REFUNDED';
    if (status === 'PROCESSING' || status === 'REFUND_PENDING') return 'PENDING';
    return 'UNPAID';
  }

  private actorRole(action: OrderAction): string {
    if (['CONFIRM', 'REJECT', 'RESOLVE_ISSUE', 'INITIATE_REFUND'].includes(action)) return 'ADMIN';
    if (['START_COOKING', 'COMPLETE_COOKING', 'QUALITY_PASSED', 'QUALITY_FAILED', 'MARK_READY'].includes(action)) return 'KITCHEN';
    if (action === 'COMPLETE_DELIVERY') return 'COURIER';
    if (action.startsWith('PAYMENT_')) return 'SYSTEM';
    return 'CUSTOMER';
  }

  private notificationDedupeKey(orderId: string, status: string): string {
    const events: Record<string, string> = {
      CONFIRMED: 'ORDER_CONFIRMED', COOKING: 'ORDER_COOKING', READY: 'ORDER_READY',
      DELIVERING: 'ORDER_DELIVERING', COMPLETED: 'ORDER_COMPLETED',
      CANCELLED: 'ORDER_CANCELLED', REJECTED: 'ORDER_CANCELLED',
      PENDING_CONFIRMATION: 'ORDER_PLACED', PENDING_PAYMENT: 'ORDER_PLACED',
    };
    return `order:${orderId}:${events[status] ?? status}`;
  }

  private notificationTitle(status: string): string {
    const labels: Record<string, string> = {
      CONFIRMED: 'Подтверждён', COOKING: 'Готовится', QUALITY_CHECK: 'Проверка качества',
      REQUIRES_RESOLUTION: 'Требуется решение проблемы', PACKAGING: 'Упаковывается',
      READY: 'Готов', DELIVERING: 'Доставляется', COMPLETED: 'Выполнен',
      REJECTED: 'Отклонён', CANCELLED: 'Отменён', PENDING_CONFIRMATION: 'Ожидает подтверждения',
      PAYMENT_FAILED: 'Ошибка оплаты', PENDING_PAYMENT: 'Ожидает оплаты',
    };
    return labels[status] ?? status;
  }
}
