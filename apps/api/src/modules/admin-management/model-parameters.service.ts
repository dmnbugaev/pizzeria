import { Injectable } from '@nestjs/common';
import type { AuthUser } from '@anime-pizza/contracts';
import type { Prisma } from '@prisma/client';
import { DomainError } from '../../common/domain-error.js';
import { PrismaService } from '../../infrastructure/prisma/prisma.service.js';
import type { PatchModelParametersInput } from './admin-management.schemas.js';

@Injectable()
export class ModelParametersService {
  constructor(private readonly prisma: PrismaService) {}

  /** Все конфигурации модели с полной историей версий. */
  listConfigurations() {
    return this.prisma.mathematicalModelConfiguration.findMany({
      include: { versions: { orderBy: { version: 'desc' } } },
      orderBy: { code: 'asc' },
    });
  }

  async getConfiguration(code: string) {
    const configuration = await this.prisma.mathematicalModelConfiguration.findUnique({
      where: { code },
      include: { versions: { orderBy: { version: 'desc' } } },
    });
    if (!configuration) throw new DomainError('NOT_FOUND', 'Конфигурация математической модели не найдена.');
    return configuration;
  }

  /**
   * Изменение параметров модели: создаёт НОВУЮ версию (снимок) вместо мутации истории.
   * Предыдущая активная версия закрывается (isActive=false, validTo=now), изменение
   * фиксируется в журнале аудита. Вся операция атомарна.
   */
  async createVersionSnapshot(code: string, input: PatchModelParametersInput, actor: AuthUser) {
    return this.prisma.$transaction(async (transaction) => {
      const configuration = await transaction.mathematicalModelConfiguration.findUnique({
        where: { code },
        include: { versions: { orderBy: { version: 'desc' }, take: 1 } },
      });
      if (!configuration) throw new DomainError('NOT_FOUND', 'Конфигурация математической модели не найдена.');

      const latest = configuration.versions[0] ?? null;
      const currentParameters =
        latest?.parameters && typeof latest.parameters === 'object' && !Array.isArray(latest.parameters)
          ? (latest.parameters as Record<string, unknown>)
          : {};
      const mergedParameters = { ...currentParameters, ...input.parameters } as Prisma.InputJsonObject;
      const now = new Date();

      const newVersion = await transaction.modelVersion.create({
        data: {
          configurationId: configuration.id,
          version: (latest?.version ?? 0) + 1,
          algorithm: latest?.algorithm ?? 'default',
          parameters: mergedParameters,
          isActive: true,
          validFrom: now,
        },
      });

      if (latest) {
        await transaction.modelVersion.updateMany({
          where: { id: latest.id, isActive: true },
          data: { isActive: false, validTo: now },
        });
      }

      await transaction.auditLog.create({
        data: {
          actorId: actor.id,
          action: 'MODEL_PARAMETERS_UPDATED',
          entityType: 'MathematicalModelConfiguration',
          entityId: configuration.id,
          before: latest
            ? { versionId: latest.id, version: latest.version, parameters: latest.parameters }
            : { versionId: null, version: null, parameters: null },
          after: {
            versionId: newVersion.id,
            version: newVersion.version,
            parameters: mergedParameters,
            changedKeys: Object.keys(input.parameters),
            ...(input.reason !== undefined ? { reason: input.reason } : {}),
          } as Prisma.InputJsonObject,
        },
      });

      return newVersion;
    });
  }
}
