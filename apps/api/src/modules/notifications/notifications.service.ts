import { Injectable } from '@nestjs/common';
import type { AuthUser } from '@anime-pizza/contracts';
import { DomainError } from '../../common/domain-error.js';
import { PrismaService } from '../../infrastructure/prisma/prisma.service.js';

@Injectable()
export class NotificationsService {
  constructor(private readonly prisma: PrismaService) {}
  list(user: AuthUser) { return this.prisma.notification.findMany({ where: { userId: user.id }, orderBy: { createdAt: 'desc' }, take: 100 }); }
  async read(user: AuthUser, id: string) {
    const result = await this.prisma.notification.updateMany({
      where: { id, userId: user.id }, data: { status: 'READ', readAt: new Date() },
    });
    if (!result.count) throw new DomainError('NOT_FOUND', 'Уведомление не найдено.');
    return { id, status: 'READ' };
  }
}
