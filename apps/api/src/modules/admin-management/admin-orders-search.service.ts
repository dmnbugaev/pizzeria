import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service.js';
import type { AdminOrdersQuery } from './admin-management.schemas.js';

const SORT_MAP: Record<NonNullable<AdminOrdersQuery['sort']>, Prisma.OrderOrderByWithRelationInput> = {
  createdAt_desc: { createdAt: 'desc' },
  createdAt_asc: { createdAt: 'asc' },
  placedAt_desc: { placedAt: 'desc' },
  placedAt_asc: { placedAt: 'asc' },
  total_desc: { total: 'desc' },
  total_asc: { total: 'asc' },
};

/**
 * Пагинированный поиск заказов для администратора.
 * Отдельный от admin/orders маршрут: admin-management/orders.
 */
@Injectable()
export class AdminOrdersSearchService {
  constructor(private readonly prisma: PrismaService) {}

  async search(query: AdminOrdersQuery) {
    const where: Prisma.OrderWhereInput = {
      ...(query.search
        ? {
            OR: [
              { number: { contains: query.search, mode: 'insensitive' } },
              { customerNameSnapshot: { contains: query.search, mode: 'insensitive' } },
              { customerPhoneSnapshot: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.fulfillmentMethod ? { fulfillmentMethod: query.fulfillmentMethod } : {}),
      ...(query.paymentStatus ? { payment: { is: { status: query.paymentStatus } } } : {}),
      ...(query.from || query.to
        ? {
            placedAt: {
              ...(query.from ? { gte: new Date(query.from) } : {}),
              ...(query.to ? { lte: new Date(query.to) } : {}),
            },
          }
        : {}),
    };
    const orderBy = SORT_MAP[query.sort ?? 'createdAt_desc'];

    const [total, items] = await this.prisma.$transaction([
      this.prisma.order.count({ where }),
      this.prisma.order.findMany({
        where,
        orderBy,
        skip: (query.page - 1) * query.limit,
        take: query.limit,
        select: {
          id: true,
          number: true,
          status: true,
          fulfillmentMethod: true,
          paymentMethod: true,
          total: true,
          currency: true,
          customerNameSnapshot: true,
          customerPhoneSnapshot: true,
          placedAt: true,
          completedAt: true,
          cancelledAt: true,
          version: true,
          payment: { select: { status: true } },
          delivery: { select: { status: true } },
          _count: { select: { items: true } },
        },
      }),
    ]);

    return {
      items: items.map((order) => ({
        id: order.id,
        number: order.number,
        status: order.status,
        fulfillmentMethod: order.fulfillmentMethod,
        paymentMethod: order.paymentMethod,
        totalMinor: order.total,
        currency: order.currency,
        customer: { name: order.customerNameSnapshot, phone: order.customerPhoneSnapshot },
        paymentStatus: order.payment?.status ?? null,
        deliveryStatus: order.delivery?.status ?? null,
        itemsCount: order._count.items,
        version: order.version,
        placedAt: order.placedAt,
        completedAt: order.completedAt,
        cancelledAt: order.cancelledAt,
      })),
      page: query.page,
      limit: query.limit,
      total,
    };
  }
}
