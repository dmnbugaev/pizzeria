import { Subject } from 'rxjs';
import type { DomainEventDispatcher } from '../../business-processes/application/events/event-dispatcher.js';
import type { ProcessExecutionRecorder } from '../../business-processes/application/process-execution-recorder.js';
import { mapOutboxToDomainEvent } from './outbox-event.mapper.js';
import type { OutboxRecordView, OutboxStorePort } from './outbox-store.port.js';

/** Событие, транслируемое в SSE-потоки после успешной публикации. */
export interface RealtimeEvent {
  readonly id: string;
  readonly type: string;
  readonly orderId: string;
  readonly customerId: string | null;
  readonly courierId: string | null;
  readonly occurredAt: string;
  readonly orderVersion: number | null;
  readonly payload: unknown;
}

export interface OutboxProcessorOptions {
  /** Размер пачки за тик. По умолчанию 50. */
  readonly batchSize?: number;
  /** Длительность lease при claim, мс. По умолчанию 30 000. */
  readonly leaseMs?: number;
  /** База экспоненциальной паузы между повторами, мс. По умолчанию 1 000. */
  readonly baseRetryDelayMs?: number;
  /** Максимальная пауза между повторами, мс. По умолчанию 60 000. */
  readonly maxRetryDelayMs?: number;
  readonly now?: () => Date;
}

interface BpmnMapping {
  readonly process: string;
  readonly elementId: string;
  readonly outcome?: string;
}

/**
 * Процессор outbox: единственное место публикации доменных событий наружу.
 *
 * Порядок обработки записи (устойчивый к сбоям):
 *   1. claim lease (параллельные воркеры не дублируют обработку);
 *   2. доменное событие → DomainEventDispatcher (observers + ProcessedEvent
 *      inbox: каждый обработчик выполняется один раз даже при повторах);
 *   3. запись ProcessExecutionEvent ДО публикации (журнал не теряется);
 *   4. markPublished — точка «коммита»;
 *   5. SSE-рассылка ПОСЛЕ публикации (не наоборот);
 *   6. любой сбой до публикации → attempts/lastError/availableAt,
 *      статус остаётся PENDING — событие будет обработано повторно.
 */
export class OutboxEventProcessor {
  /** Поток успешно опубликованных событий для SSE-подписчиков. */
  readonly publishedEvents = new Subject<RealtimeEvent>();

  private readonly batchSize: number;
  private readonly leaseMs: number;
  private readonly baseRetryDelayMs: number;
  private readonly maxRetryDelayMs: number;
  private readonly now: () => Date;

  constructor(
    private readonly store: OutboxStorePort,
    private readonly dispatcher: DomainEventDispatcher,
    private readonly recorder: ProcessExecutionRecorder,
    options: OutboxProcessorOptions = {},
  ) {
    this.batchSize = options.batchSize ?? 50;
    this.leaseMs = options.leaseMs ?? 30_000;
    this.baseRetryDelayMs = options.baseRetryDelayMs ?? 1_000;
    this.maxRetryDelayMs = options.maxRetryDelayMs ?? 60_000;
    this.now = options.now ?? (() => new Date());
  }

  /** Обработать доступную пачку; возвращает число опубликованных событий. */
  async processPending(): Promise<number> {
    const now = this.now();
    const claimed = await this.store.claimPendingBatch({
      now,
      leaseUntil: new Date(now.getTime() + this.leaseMs),
      limit: this.batchSize,
    });
    let published = 0;
    for (const record of claimed) {
      if (await this.processOne(record)) {
        published += 1;
      }
    }
    return published;
  }

  /** @returns true, если событие опубликовано; false — ушло на повтор. */
  private async processOne(record: OutboxRecordView): Promise<boolean> {
    try {
      const routing = await this.store.loadOrderRouting(record.aggregateType, record.aggregateId);

      // Шаг 2: доменные наблюдатели (идемпотентны через ProcessedEvent inbox).
      if (routing) {
        const domainEvent = mapOutboxToDomainEvent(record, routing);
        if (domainEvent) {
          await this.dispatcher.dispatchAfterCommit([domainEvent]);
        }
      }

      // Шаг 3: запись шага бизнес-процесса ДО публикации.
      if (routing && record.aggregateType === 'Order') {
        await this.recordProcessVisit(record);
      }

      // Шаг 4: «коммит» публикации.
      const marked = await this.store.markPublished(record.id, this.now());
      if (!marked) {
        return false; // lease потерян, событие обработает другой воркер
      }

      // Шаг 5: SSE только после успешной публикации.
      this.publishedEvents.next({
        id: record.id,
        type: record.eventType,
        orderId: record.aggregateId,
        customerId: routing?.customerId ?? null,
        courierId: routing?.courierId ?? null,
        occurredAt: record.createdAt.toISOString(),
        orderVersion: this.readVersion(record),
        payload: this.enrichPayload(record),
      });
      return true;
    } catch (error) {
      // Шаг 6: повтор с экспоненциальной паузой; статус остаётся PENDING.
      const message = error instanceof Error ? error.message : String(error);
      const delay = Math.min(
        this.baseRetryDelayMs * 2 ** Math.max(0, record.attempts - 1),
        this.maxRetryDelayMs,
      );
      await this.store.rescheduleForRetry(
        record.id,
        message,
        new Date(this.now().getTime() + delay),
      );
      return false;
    }
  }

  private async recordProcessVisit(record: OutboxRecordView): Promise<void> {
    const mapping = mapBpmnElement(record.eventType);
    const payload =
      typeof record.payload === 'object' && record.payload !== null
        ? (record.payload as Record<string, unknown>)
        : {};
    const fromState = payload['from'] !== undefined ? String(payload['from']) : undefined;
    await this.recorder.recordVisit({
      executionId: record.aggregateId,
      orderId: record.aggregateId,
      elementId: mapping.elementId,
      definitionCode: mapping.process,
      eventType: record.eventType,
      ...(mapping.outcome !== undefined ? { gatewayOutcome: mapping.outcome } : {}),
      ...(fromState !== undefined ? { fromState } : {}),
      toState: String(payload['to'] ?? payload['status'] ?? 'UNKNOWN'),
      payload: { outboxEventId: record.id, ...payload },
    });
  }

  private readVersion(record: OutboxRecordView): number | null {
    const payload = record.payload;
    if (typeof payload === 'object' && payload !== null && 'version' in payload) {
      const version = Number((payload as Record<string, unknown>)['version']);
      return Number.isFinite(version) ? version : null;
    }
    return null;
  }

  private enrichPayload(record: OutboxRecordView): unknown {
    const payload = record.payload;
    if (typeof payload !== 'object' || payload === null) {
      return payload;
    }
    const source = payload as Record<string, unknown>;
    const status = source['status'] ?? source['to'];
    return { ...source, status };
  }

  complete(): void {
    this.publishedEvents.complete();
  }
}

/** Отображение типа outbox-события на элемент BPMN (перенесено из прежнего RealtimeService). */
export function mapBpmnElement(eventType: string): BpmnMapping {
  const fulfillment: Record<string, { elementId: string; outcome?: string }> = {
    'order.cooking.started': { elementId: 'Task_SostoyanieCooking' },
    'order.cooking.completed': { elementId: 'Task_ProveritKachestvo' },
    'order.quality.failed': { elementId: 'Gateway_Sootvetstvuet', outcome: 'FAILED' },
    'order.quality.passed': { elementId: 'Task_UpakovatZakaz', outcome: 'PASSED' },
    'order.ready': { elementId: 'Task_SostoyanieReady' },
    'order.courier.assigned': { elementId: 'Task_SostoyanieDelivering' },
    'order.delivery.completed': { elementId: 'Task_SostoyanieCompleted' },
    'order.pickup.confirmed': { elementId: 'Task_SostoyanieCompleted' },
    'order.issue.raised': { elementId: 'Gateway_VozmozhnoPrigotovit', outcome: 'PROBLEM' },
    'order.issue.resolved': { elementId: 'Gateway_ProblemaReshena', outcome: 'RESOLVED' },
  };
  const fulfillmentMapping = fulfillment[eventType];
  if (fulfillmentMapping) {
    return { process: 'order-fulfillment', ...fulfillmentMapping };
  }
  const processing: Record<string, string> = {
    OrderCreated: 'Task_SozdanieZakaza',
    OrderPendingConfirmation: 'Task_SozdanieZakaza',
    PaymentSucceeded: 'Task_ObrabotkaPlatezha',
    PaymentFailed: 'Gateway_OplataProshla',
    'order.confirmed': 'Task_SostoyanieConfirmed',
    'order.rejected': 'Task_OtklonitZakaz',
    RefundCompleted: 'Task_VozvratSredstv',
    OrderCancelled: 'EndEvent_ZakazOtmenyen',
    'order.cancelled': 'EndEvent_ZakazOtmenyen',
  };
  return {
    process: 'order-processing',
    elementId: processing[eventType] ?? 'Task_SozdanieZakaza',
  };
}
