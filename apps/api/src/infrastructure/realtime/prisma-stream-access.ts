import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
  StreamAccessCheck,
  StreamAccessDecision,
  StreamAccessPort,
} from '../../modules/realtime/stream-access.port.js';

/**
 * Production-адаптер StreamAccessPort: периодическая проверка допуска
 * SSE-подписки — пользователь активен, роль не изменилась с момента
 * открытия потока, заказ по-прежнему доступен (владение клиентом /
 * назначение курьером).
 */
@Injectable()
export class PrismaStreamAccess implements StreamAccessPort {
  constructor(private readonly prisma: PrismaService) {}

  async check(input: StreamAccessCheck): Promise<StreamAccessDecision> {
    const user = await this.prisma.user.findUnique({ where: { id: input.userId } });
    if (!user || !user.isActive) {
      return { allowed: false, reason: 'USER_INACTIVE' };
    }
    if (user.role !== input.initialRole) {
      return { allowed: false, reason: 'ROLE_CHANGED' };
    }
    if (input.orderId === undefined) {
      return { allowed: true };
    }

    const order = await this.prisma.order.findUnique({
      where: { id: input.orderId },
      include: { delivery: true },
    });
    if (!order) {
      return { allowed: false, reason: 'ORDER_ACCESS_REVOKED' };
    }
    switch (input.initialRole) {
      case 'ADMIN':
      case 'KITCHEN':
        return { allowed: true };
      case 'CUSTOMER':
        return order.customerId === input.userId
          ? { allowed: true }
          : { allowed: false, reason: 'ORDER_ACCESS_REVOKED' };
      case 'COURIER':
        return order.delivery?.courierId === input.userId
          ? { allowed: true }
          : { allowed: false, reason: 'ORDER_ACCESS_REVOKED' };
    }
  }
}
