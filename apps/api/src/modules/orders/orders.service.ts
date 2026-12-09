import { Injectable } from '@nestjs/common';
import type { AuthUser, OrderStatus } from '@anime-pizza/contracts';
import type { Prisma } from '@prisma/client';
import { DomainError } from '../../common/domain-error.js';
import { PrismaService } from '../../infrastructure/prisma/prisma.service.js';
import { ProductPricingService } from '../catalog/product-pricing.service.js';
import { OrderOperationsService } from './application/order-operations.service.js';

/** Операционные статусы, доступные кухне в общем списке заказов. */
const KITCHEN_OPERATIONAL_STATUSES: readonly OrderStatus[] = [
  'CONFIRMED', 'COOKING', 'QUALITY_CHECK', 'REQUIRES_RESOLUTION', 'PACKAGING', 'READY',
];

const orderInclude = {
  items: { include: { ingredients: true } },
  payment: { include: { attempts: true, refunds: true } },
  delivery: {
    include: {
      address: true,
      zone: true,
      // Только публичные поля курьера: passwordHash и прочие данные user не выбираются.
      courier: { select: { userId: true, user: { select: { firstName: true, lastName: true } } } },
    },
  },
  statusHistory: { orderBy: { createdAt: 'asc' } },
  timePredictions: { orderBy: { createdAt: 'desc' }, take: 1 },
  calculationSnapshot: true,
} satisfies Prisma.OrderInclude;

@Injectable()
export class OrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly productPricing: ProductPricingService,
    private readonly operations: OrderOperationsService,
  ) {}

  async list(user: AuthUser, page = 1, limit = 20) {
    // Scope по роли: CUSTOMER — только свои заказы, COURIER — только свои доставки,
    // KITCHEN — только операционные статусы (без всей истории), ADMIN — всё.
    const where: Prisma.OrderWhereInput =
      user.role === 'CUSTOMER' ? { customerId: user.id }
        : user.role === 'COURIER' ? { delivery: { is: { courierId: user.id } } }
          : user.role === 'KITCHEN' ? { status: { in: [...KITCHEN_OPERATIONAL_STATUSES] } }
            : {};
    const [total, items] = await this.prisma.$transaction([
      this.prisma.order.count({ where }),
      this.prisma.order.findMany({ where, include: orderInclude, orderBy: { createdAt: 'desc' }, skip: (page - 1) * limit, take: limit }),
    ]);
    return { items: items.map((order) => this.mapOrder(order)), page, limit, total };
  }

  async get(user: AuthUser, orderId: string) {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, ...(user.role === 'CUSTOMER' ? { customerId: user.id } : {}) },
      include: orderInclude,
    });
    if (!order) throw new DomainError('NOT_FOUND', 'Заказ не найден.');
    if (user.role === 'COURIER' && order.delivery?.courierId !== user.id) throw new DomainError('ACCESS_DENIED');
    return this.mapOrder(order);
  }

  async history(user: AuthUser, orderId: string) {
    await this.get(user, orderId);
    return this.prisma.orderStatusHistory.findMany({ where: { orderId }, orderBy: { createdAt: 'asc' } });
  }

  async processEvents(user: AuthUser, orderId: string) {
    await this.get(user, orderId);
    return this.prisma.processExecutionEvent.findMany({ where: { orderId }, orderBy: { createdAt: 'asc' } });
  }

  async cancel(user: AuthUser, orderId: string, reason: string) {
    if (user.role !== 'CUSTOMER' && user.role !== 'ADMIN') throw new DomainError('ACCESS_DENIED');
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, ...(user.role === 'CUSTOMER' ? { customerId: user.id } : {}) },
    });
    if (!order) throw new DomainError('NOT_FOUND', 'Заказ не найден.');
    return this.operations.execute(user, orderId, 'CANCEL', order.version, { reason });
  }

  async repeat(user: AuthUser, orderId: string) {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, customerId: user.id }, include: { items: { include: { ingredients: true } } },
    });
    if (!order) throw new DomainError('NOT_FOUND', 'Заказ не найден.');
    const snapshots: Array<{ item: (typeof order.items)[number]; snapshot: Awaited<ReturnType<ProductPricingService['calculate']>> }> = [];
    for (const item of order.items) {
      if (!item.productId) throw new DomainError('PRODUCT_UNAVAILABLE');
      const snapshot = await this.productPricing.calculate(item.productId, Math.min(item.quantity, 20), item.kindSnapshot === 'PIZZA' ? {
        sizeId: item.sizeNameSnapshot ?? '', doughId: item.doughNameSnapshot ?? '',
        extraIngredientIds: item.ingredients.filter((ingredient) => ingredient.action === 'EXTRA' && ingredient.ingredientId).map((ingredient) => ingredient.ingredientId!),
        removedIngredientIds: item.ingredients.filter((ingredient) => ingredient.action === 'REMOVED' && ingredient.ingredientId).map((ingredient) => ingredient.ingredientId!),
        sauceIds: [],
      } : undefined);
      snapshots.push({ item, snapshot });
    }
    await this.prisma.$transaction(async (transaction) => {
      await transaction.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${user.id}))`;
      let cart = await transaction.cart.findFirst({ where: { customerId: user.id, status: 'ACTIVE' } });
      if (!cart) cart = await transaction.cart.create({ data: { customerId: user.id } });
      for (const { item, snapshot } of snapshots) {
        await transaction.cartItem.create({ data: {
          cartId: cart.id, productId: item.productId!, quantity: item.quantity,
          unitPrice: snapshot.unitPriceMinor, pizzaSizeId: snapshot.sizeId, doughTypeId: snapshot.doughId,
          options: { create: snapshot.options },
        } });
      }
      await transaction.cart.update({ where: { id: cart.id }, data: { version: { increment: 1 } } });
    });
    return { success: true, message: 'Позиции добавлены в корзину по текущим ценам.' };
  }

  /**
   * Allowlist DTO платежа: без idempotencyKey, transactionRef, попыток оплаты
   * и служебных ссылок — только поля, нужные клиентам (в т.ч. admin frontend).
   */
  private mapPayment(payment: any) {
    if (!payment) return null;
    return {
      id: payment.id,
      status: payment.status,
      amount: payment.amount,
      paidAt: payment.paidAt,
      refunds: (payment.refunds ?? []).map((refund: any) => ({
        id: refund.id,
        status: refund.status,
        amount: refund.amount,
      })),
    };
  }

  /**
   * Allowlist DTO доставки: без вложенных address/zone/user-объектов,
   * курьер — только публичные id и имя.
   */
  private mapDelivery(delivery: any) {
    if (!delivery) return null;
    const courier = delivery.courier
      ? {
          id: delivery.courier.userId as string,
          name: [delivery.courier.user?.firstName, delivery.courier.user?.lastName]
            .filter(Boolean)
            .join(' ')
            .trim() || null,
        }
      : null;
    return {
      id: delivery.id,
      status: delivery.status,
      courierId: delivery.courierId,
      addressSnapshot: delivery.addressSnapshot,
      courier,
    };
  }

  private mapOrder(order: any) {
    return {
      id: order.id, number: order.number, status: order.status, version: order.version,
      paymentStatus: order.payment?.status ?? 'PENDING',
      total: { amountMinor: order.total, currency: 'RUB' },
      subtotal: { amountMinor: order.subtotal, currency: 'RUB' },
      discount: { amountMinor: order.discount, currency: 'RUB' },
      deliveryCost: { amountMinor: order.deliveryFee, currency: 'RUB' },
      itemsCount: order.items.reduce((sum: number, item: any) => sum + item.quantity, 0),
      createdAt: order.placedAt,
      predictedCompletionAt: order.timePredictions[0]?.predictedDeliveryAt ?? null,
      address: order.delivery?.addressSnapshot ?? null,
      customerName: order.customerNameSnapshot, phone: order.customerPhoneSnapshot, comment: null,
      fulfillmentMethod: order.fulfillmentMethod, paymentMethod: order.paymentMethod,
      subtotalMinor: order.subtotal, discountMinor: order.discount,
      deliveryCostMinor: order.deliveryFee, totalMinor: order.total,
      customer: { name: order.customerNameSnapshot, phone: order.customerPhoneSnapshot },
      items: order.items.map((item: any) => ({
        id: item.id, orderId: order.id, productId: item.productId, sku: item.skuSnapshot, name: item.nameSnapshot,
        productName: item.nameSnapshot, imageVariant: item.skuSnapshot,
        unitPrice: { amountMinor: item.unitPrice, currency: 'RUB' },
        lineTotal: { amountMinor: item.total, currency: 'RUB' },
        configuration: item.kindSnapshot === 'PIZZA' ? {
          sizeId: item.sizeNameSnapshot, sizeLabel: item.sizeNameSnapshot ?? '',
          doughId: item.doughNameSnapshot, doughLabel: item.doughNameSnapshot ?? '',
          extras: item.ingredients.filter((ingredient: any) => ingredient.action === 'EXTRA'),
          removals: item.ingredients.filter((ingredient: any) => ingredient.action === 'REMOVED'), sauces: [],
        } : null,
        kind: item.kindSnapshot, size: item.sizeNameSnapshot, dough: item.doughNameSnapshot,
        quantity: item.quantity, unitPriceMinor: item.unitPrice, totalMinor: item.total,
        ingredients: item.ingredients,
      })),
      payment: this.mapPayment(order.payment),
      delivery: this.mapDelivery(order.delivery),
      history: order.statusHistory,
      events: order.statusHistory.map((event: any) => ({
        eventId: event.id, eventType: event.processEventId ?? 'STATUS_CHANGED', status: event.toStatus,
        orderVersion: order.version, occurredAt: event.createdAt,
        message: event.reason ?? `Статус изменён: ${event.toStatus}`,
      })), prediction: order.timePredictions[0] ?? null,
      calculation: order.calculationSnapshot,
      placedAt: order.placedAt, confirmedAt: order.confirmedAt,
      completedAt: order.completedAt, cancelledAt: order.cancelledAt,
    };
  }
}
