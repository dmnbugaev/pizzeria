import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service.js';
import type { AnalyticsRange } from './admin-management.schemas.js';
import {
  averageAmountMinor,
  averageDurationMinutes,
  computeNetRevenue,
  extractPredictedTotalMinutes,
  summarizeForecast,
} from './analytics.helpers.js';

const TERMINAL_ORDER_STATUSES = ['COMPLETED', 'CANCELLED', 'REJECTED'] as const;
const ACTIVE_KITCHEN_TASK_STATUSES = ['PENDING', 'IN_PROGRESS'] as const;
const ACTIVE_DELIVERY_STATUSES = ['PENDING', 'ASSIGNED', 'IN_TRANSIT'] as const;

function dateRange(range: AnalyticsRange): { gte?: Date; lte?: Date } | undefined {
  if (!range.from && !range.to) return undefined;
  return {
    ...(range.from ? { gte: new Date(range.from) } : {}),
    ...(range.to ? { lte: new Date(range.to) } : {}),
  };
}

@Injectable()
export class AdminAnalyticsService {
  constructor(private readonly prisma: PrismaService) {}

  private period(range: AnalyticsRange) {
    return { from: range.from ?? null, to: range.to ?? null };
  }

  /** Заказы: счётчики по состояниям и фактические средние времена выполнения/приготовления. */
  async orders(range: AnalyticsRange) {
    const placedAt = dateRange(range);
    const where: Prisma.OrderWhereInput = placedAt ? { placedAt } : {};
    const grouped = await this.prisma.order.groupBy({ by: ['status'], where, orderBy: { status: 'asc' }, _count: { _all: true } });
    const countByStatus = new Map(grouped.map((row) => [row.status, row._count._all]));
    const total = grouped.reduce((sum, row) => sum + row._count._all, 0);
    const completed = countByStatus.get('COMPLETED') ?? 0;
    const cancelled = countByStatus.get('CANCELLED') ?? 0;
    const rejected = countByStatus.get('REJECTED') ?? 0;
    const active = total - TERMINAL_ORDER_STATUSES.reduce((sum, status) => sum + (countByStatus.get(status) ?? 0), 0);

    const completedOrders = await this.prisma.order.findMany({
      where: { ...where, status: 'COMPLETED', completedAt: { not: null } },
      select: { placedAt: true, confirmedAt: true, completedAt: true },
    });

    return {
      period: this.period(range),
      total,
      active,
      completed,
      cancelled,
      rejected,
      byStatus: Object.fromEntries(countByStatus),
      averageFulfillmentMinutes: averageDurationMinutes(
        completedOrders.map((order) => ({ start: order.placedAt, end: order.completedAt })),
      ),
      averagePreparationMinutes: averageDurationMinutes(
        completedOrders.map((order) => ({ start: order.confirmedAt, end: order.completedAt })),
      ),
    };
  }

  /**
   * Выручка: чистые признанные платежи в статусе PAID (полностью возвращённые
   * со статусом REFUNDED исключены) минус успешные частичные возвраты по ним.
   */
  async revenue(range: AnalyticsRange) {
    const createdAt = dateRange(range);
    const paymentWhere: Prisma.PaymentWhereInput = createdAt ? { createdAt } : {};

    const [paidPayments, failedCount, refundedCount, succeededRefunds] = await this.prisma.$transaction([
      this.prisma.payment.findMany({ where: { ...paymentWhere, status: 'PAID' }, select: { amount: true } }),
      this.prisma.payment.count({ where: { ...paymentWhere, status: 'FAILED' } }),
      this.prisma.payment.count({ where: { ...paymentWhere, status: 'REFUNDED' } }),
      this.prisma.refund.findMany({
        where: { status: 'SUCCEEDED', payment: { status: 'PAID', ...(createdAt ? { createdAt } : {}) } },
        select: { amount: true },
      }),
    ]);

    const { grossMinor, refundedMinor, netMinor } = computeNetRevenue(paidPayments, succeededRefunds);

    return {
      period: this.period(range),
      currency: 'RUB',
      paidCount: paidPayments.length,
      failedCount,
      refundedCount,
      grossMinor,
      refundedMinor,
      netMinor,
      averageOrderValueMinor: averageAmountMinor(grossMinor, paidPayments.length),
    };
  }

  /** Кухня: фактическая загрузка — активные задачи и ресурсы, средняя длительность задач. */
  async kitchen(range: AnalyticsRange) {
    const completedAt = dateRange(range);
    const resourcesTotal = await this.prisma.kitchenResource.count();
    const resourcesActive = await this.prisma.kitchenResource.count({ where: { isActive: true } });
    const activeResources = await this.prisma.kitchenResource.findMany({
      where: { isActive: true },
      select: { capacity: true },
    });
    const tasksByStatus = await this.prisma.kitchenTask.groupBy({
      by: ['status'],
      orderBy: { status: 'asc' },
      _count: { _all: true },
    });
    const completedTasks = await this.prisma.kitchenTask.findMany({
      where: {
        status: 'COMPLETED',
        ...(completedAt ? { completedAt: { not: null, ...completedAt } } : { completedAt: { not: null } }),
      },
      select: { startedAt: true, completedAt: true },
    });

    const taskCountByStatus = new Map(tasksByStatus.map((row) => [row.status, row._count._all]));
    const activeTasks = ACTIVE_KITCHEN_TASK_STATUSES.reduce(
      (sum, status) => sum + (taskCountByStatus.get(status) ?? 0),
      0,
    );

    return {
      period: this.period(range),
      resources: {
        total: resourcesTotal,
        active: resourcesActive,
        totalCapacity: activeResources.reduce((sum, resource) => sum + resource.capacity, 0),
      },
      tasks: {
        active: activeTasks,
        pending: taskCountByStatus.get('PENDING') ?? 0,
        inProgress: taskCountByStatus.get('IN_PROGRESS') ?? 0,
        byStatus: Object.fromEntries(taskCountByStatus),
      },
      completedInPeriod: completedTasks.length,
      averageTaskMinutes: averageDurationMinutes(
        completedTasks.map((task) => ({ start: task.startedAt, end: task.completedAt })),
      ),
    };
  }

  /** Доставка: активные курьеры и доставки, среднее фактическое время доставки. */
  async delivery(range: AnalyticsRange) {
    const deliveredAt = dateRange(range);
    const couriersTotal = await this.prisma.courier.count();
    const couriersActive = await this.prisma.courier.count({ where: { isActive: true } });
    const deliveriesByStatus = await this.prisma.delivery.groupBy({
      by: ['status'],
      orderBy: { status: 'asc' },
      _count: { _all: true },
    });
    const deliveredOrders = await this.prisma.delivery.findMany({
      where: {
        status: 'DELIVERED',
        ...(deliveredAt ? { deliveredAt: { not: null, ...deliveredAt } } : { deliveredAt: { not: null } }),
      },
      select: { dispatchedAt: true, deliveredAt: true },
    });

    const deliveryCountByStatus = new Map(deliveriesByStatus.map((row) => [row.status, row._count._all]));
    const activeDeliveries = ACTIVE_DELIVERY_STATUSES.reduce(
      (sum, status) => sum + (deliveryCountByStatus.get(status) ?? 0),
      0,
    );

    return {
      period: this.period(range),
      couriers: { total: couriersTotal, active: couriersActive },
      deliveries: {
        active: activeDeliveries,
        byStatus: Object.fromEntries(deliveryCountByStatus),
      },
      deliveredInPeriod: deliveredOrders.length,
      averageDeliveryMinutes: averageDurationMinutes(
        deliveredOrders.map((delivery) => ({ start: delivery.dispatchedAt, end: delivery.deliveredAt })),
      ),
    };
  }

  /**
   * Точность прогнозов по фактически завершённым заказам: MAE/RMSE/Bias.
   * Пустой набор — явный ответ { count: 0, metrics: null }.
   */
  async predictions(range: AnalyticsRange) {
    const completedAt = dateRange(range);
    const orders = await this.prisma.order.findMany({
      where: {
        status: 'COMPLETED',
        completedAt: { not: null, ...(completedAt ?? {}) },
        timePredictions: { some: {} },
      },
      select: {
        id: true,
        placedAt: true,
        completedAt: true,
        timePredictions: { orderBy: { createdAt: 'desc' }, take: 1 },
      },
      orderBy: { completedAt: 'asc' },
      take: 1000,
    });

    const records: { forecast: number; actual: number }[] = [];
    for (const order of orders) {
      const prediction = order.timePredictions[0];
      if (!prediction || !order.completedAt) continue;
      const forecast = extractPredictedTotalMinutes(prediction, order.placedAt);
      const actual = (order.completedAt.getTime() - order.placedAt.getTime()) / 60_000;
      if (forecast === null || !Number.isFinite(actual) || actual < 0) continue;
      records.push({ forecast, actual });
    }

    return { period: this.period(range), count: records.length, metrics: summarizeForecast(records) };
  }
}
