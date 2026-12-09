import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
  ProcessExecutionPort,
  ProcessStepRecord,
} from '../../modules/business-processes/application/process-execution-recorder.js';

const PROCESS_DEFINITION_VERSION = 1;

/**
 * Production-адаптер ProcessExecutionPort поверх `ProcessExecutionEvent`.
 *
 * Идемпотентность: шаг с payload.outboxEventId записывается один раз —
 * повторные прогоны outbox-процессора (после сбоев между записью журнала
 * и markPublished) не создают дубликатов и не искажают путь выполнения.
 * Если определение процесса не найдено в БД — шаг пропускается (no-op),
 * как и в прежнем поведении realtime-сервиса.
 */
@Injectable()
export class PrismaProcessExecutionStore implements ProcessExecutionPort {
  constructor(private readonly prisma: PrismaService) {}

  async nextSequenceNo(executionId: string): Promise<number> {
    return (await this.prisma.processExecutionEvent.count({ where: { executionId } })) + 1;
  }

  async appendStep(record: ProcessStepRecord): Promise<void> {
    const outboxEventId = record.payload?.['outboxEventId'];
    if (typeof outboxEventId === 'string') {
      const existing = await this.prisma.processExecutionEvent.findFirst({
        where: { payload: { path: ['outboxEventId'], equals: outboxEventId } },
      });
      if (existing) {
        return; // no-op: шаг для этого outbox-события уже записан
      }
    }

    if (record.definitionCode === undefined) {
      return; // без кода определения записать шаг в БД нельзя (FK Restrict)
    }
    const definition = await this.prisma.businessProcessDefinition.findUnique({
      where: {
        code_version: { code: record.definitionCode, version: PROCESS_DEFINITION_VERSION },
      },
    });
    if (!definition) {
      return; // определение не развёрнуто — пропускаем, событие не теряется
    }

    await this.prisma.processExecutionEvent.create({
      data: {
        definitionId: definition.id,
        orderId: record.orderId ?? null,
        executionId: record.executionId,
        actorId: record.actorId ?? null,
        eventType: record.eventType ?? 'process.visit',
        elementId: record.elementId,
        sequenceNo: record.sequenceNo,
        gatewayOutcome: record.gatewayOutcome ?? null,
        fromState: record.fromState ?? null,
        toState: record.toState ?? 'UNKNOWN',
        ...(record.payload !== undefined
          ? { payload: record.payload as Prisma.InputJsonValue }
          : {}),
      },
    });
  }

  async listSteps(executionId: string): Promise<ProcessStepRecord[]> {
    const rows = await this.prisma.processExecutionEvent.findMany({
      where: { executionId },
      orderBy: [{ sequenceNo: 'asc' }, { createdAt: 'asc' }],
    });
    return rows.map((row) => ({
      executionId: row.executionId,
      elementId: row.elementId ?? 'UNKNOWN',
      sequenceNo: row.sequenceNo,
      ...(row.orderId !== null ? { orderId: row.orderId } : {}),
      ...(row.actorId !== null ? { actorId: row.actorId } : {}),
      eventType: row.eventType,
      ...(row.gatewayOutcome !== null ? { gatewayOutcome: row.gatewayOutcome } : {}),
      ...(row.fromState !== null ? { fromState: row.fromState } : {}),
      toState: row.toState,
      ...(row.payload !== null ? { payload: row.payload as Record<string, unknown> } : {}),
      occurredAt: row.createdAt,
    }));
  }
}
