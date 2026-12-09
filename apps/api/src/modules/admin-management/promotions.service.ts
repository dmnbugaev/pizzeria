import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DomainError } from '../../common/domain-error.js';
import { PrismaService } from '../../infrastructure/prisma/prisma.service.js';
import {
  promotionValueIssue,
  type CreatePromotionInput,
  type UpdatePromotionInput,
} from './admin-management.schemas.js';
import { definedFields } from './defined-fields.js';

@Injectable()
export class PromotionsService {
  constructor(private readonly prisma: PrismaService) {}

  list() {
    return this.prisma.promotion.findMany({ orderBy: [{ isActive: 'desc' }, { priority: 'desc' }, { startsAt: 'desc' }] });
  }

  async create(input: CreatePromotionInput) {
    try {
      return await this.prisma.promotion.create({
        data: {
          code: input.code,
          name: input.name,
          kind: input.kind,
          value: input.value,
          ...(input.priority !== undefined ? { priority: input.priority } : {}),
          startsAt: new Date(input.startsAt),
          endsAt: new Date(input.endsAt),
        },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new DomainError('RESOURCE_CONFLICT', 'Акция с таким промокодом уже существует.');
      }
      throw error;
    }
  }

  async update(id: string, input: UpdatePromotionInput) {
    const existing = await this.prisma.promotion.findUnique({ where: { id } });
    if (!existing) throw new DomainError('NOT_FOUND', 'Акция не найдена.');
    if (input.expectedVersion !== undefined && input.expectedVersion !== existing.version) {
      throw new DomainError('RESOURCE_CONFLICT');
    }
    const kind = input.kind ?? existing.kind;
    const value = input.value ?? existing.value;
    const valueIssue = promotionValueIssue(kind, value);
    if (valueIssue) throw new DomainError('VALIDATION_FAILED', valueIssue, { value: [valueIssue] });
    const startsAt = input.startsAt !== undefined ? new Date(input.startsAt) : existing.startsAt;
    const endsAt = input.endsAt !== undefined ? new Date(input.endsAt) : existing.endsAt;
    if (startsAt.getTime() >= endsAt.getTime()) {
      throw new DomainError('VALIDATION_FAILED', 'Дата начала акции должна быть раньше даты окончания.', {
        endsAt: ['Дата начала акции должна быть раньше даты окончания.'],
      });
    }
    const { expectedVersion: _expectedVersion, startsAt: _startsAt, endsAt: _endsAt, ...fields } = input;
    try {
      return await this.prisma.promotion.update({
        where: { id },
        data: { ...definedFields(fields), startsAt, endsAt, version: { increment: 1 } },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new DomainError('RESOURCE_CONFLICT', 'Акция с таким промокодом уже существует.');
      }
      throw error;
    }
  }

  /** Мягкое отключение: акция перестаёт применяться, история заказов сохраняется. */
  async deactivate(id: string) {
    const existing = await this.prisma.promotion.findUnique({ where: { id } });
    if (!existing) throw new DomainError('NOT_FOUND', 'Акция не найдена.');
    if (!existing.isActive) return existing;
    return this.prisma.promotion.update({ where: { id }, data: { isActive: false, version: { increment: 1 } } });
  }
}
