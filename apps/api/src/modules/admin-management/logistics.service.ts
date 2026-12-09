import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DomainError } from '../../common/domain-error.js';
import { PrismaService } from '../../infrastructure/prisma/prisma.service.js';
import type {
  CourierAvailabilityInput,
  CreateKitchenResourceInput,
  UpdateDeliveryZoneInput,
  UpdateKitchenResourceInput,
} from './admin-management.schemas.js';
import { definedFields } from './defined-fields.js';

const ACTIVE_TASK_STATUSES = ['PENDING', 'IN_PROGRESS'] as const;
const ACTIVE_DELIVERY_STATUSES = ['PENDING', 'ASSIGNED', 'IN_TRANSIT'] as const;

@Injectable()
export class LogisticsService {
  constructor(private readonly prisma: PrismaService) {}

  // ---------- Ресурсы кухни ----------

  listKitchenResources() {
    return this.prisma.kitchenResource.findMany({
      include: { _count: { select: { tasks: { where: { status: { in: [...ACTIVE_TASK_STATUSES] } } } } } },
      orderBy: [{ type: 'asc' }, { name: 'asc' }],
    });
  }

  async createKitchenResource(input: CreateKitchenResourceInput) {
    try {
      return await this.prisma.kitchenResource.create({
        data: { name: input.name, type: input.type, capacity: input.capacity },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new DomainError('RESOURCE_CONFLICT', 'Ресурс кухни с таким названием уже существует.');
      }
      throw error;
    }
  }

  async updateKitchenResource(id: string, input: UpdateKitchenResourceInput) {
    const existing = await this.prisma.kitchenResource.findUnique({ where: { id } });
    if (!existing) throw new DomainError('NOT_FOUND', 'Ресурс кухни не найден.');
    try {
      return await this.prisma.kitchenResource.update({ where: { id }, data: definedFields(input) });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new DomainError('RESOURCE_CONFLICT', 'Ресурс кухни с таким названием уже существует.');
      }
      throw error;
    }
  }

  /** Мягкое отключение ресурса; запрещено при наличии активных задач. */
  async deactivateKitchenResource(id: string) {
    const existing = await this.prisma.kitchenResource.findUnique({ where: { id } });
    if (!existing) throw new DomainError('NOT_FOUND', 'Ресурс кухни не найден.');
    if (!existing.isActive) return existing;
    const activeTasks = await this.prisma.kitchenTask.count({
      where: { resourceId: id, status: { in: [...ACTIVE_TASK_STATUSES] } },
    });
    if (activeTasks > 0) {
      throw new DomainError(
        'RESOURCE_CONFLICT',
        'На ресурсе есть активные задачи. Завершите их перед отключением ресурса.',
      );
    }
    return this.prisma.kitchenResource.update({ where: { id }, data: { isActive: false } });
  }

  // ---------- Курьеры ----------

  listCouriers() {
    return this.prisma.courier.findMany({
      include: {
        user: { select: { id: true, firstName: true, lastName: true, phone: true, email: true, isActive: true } },
        zone: { select: { id: true, code: true, name: true } },
        _count: { select: { deliveries: { where: { status: { in: [...ACTIVE_DELIVERY_STATUSES] } } } } },
      },
      orderBy: [{ isActive: 'desc' }, { createdAt: 'asc' }],
    });
  }

  async setCourierAvailability(userId: string, input: CourierAvailabilityInput) {
    const courier = await this.prisma.courier.findUnique({ where: { userId } });
    if (!courier) throw new DomainError('NOT_FOUND', 'Курьер не найден.');
    if (courier.isActive === input.isActive) return courier;
    return this.prisma.courier.update({
      where: { userId },
      data: { isActive: input.isActive, version: { increment: 1 } },
    });
  }

  // ---------- Зоны доставки ----------

  listDeliveryZones() {
    return this.prisma.deliveryZone.findMany({ orderBy: [{ isActive: 'desc' }, { name: 'asc' }] });
  }

  async updateDeliveryZone(id: string, input: UpdateDeliveryZoneInput) {
    const existing = await this.prisma.deliveryZone.findUnique({ where: { id } });
    if (!existing) throw new DomainError('NOT_FOUND', 'Зона доставки не найдена.');
    const etaMin = input.etaMinMinutes ?? existing.etaMinMinutes;
    const etaMax = input.etaMaxMinutes ?? existing.etaMaxMinutes;
    if (etaMin > etaMax) {
      throw new DomainError('VALIDATION_FAILED', 'Минимальное время доставки не может быть больше максимального.', {
        etaMaxMinutes: ['Минимальное время доставки не может быть больше максимального.'],
      });
    }
    const { supportedAddresses, ...fields } = input;
    return this.prisma.deliveryZone.update({
      where: { id },
      data: {
        ...definedFields(fields),
        ...(supportedAddresses !== undefined
          ? { supportedAddresses: supportedAddresses === null ? Prisma.JsonNull : supportedAddresses }
          : {}),
      },
    });
  }
}
