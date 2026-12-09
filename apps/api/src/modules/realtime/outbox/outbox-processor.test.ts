import { describe, expect, it } from 'vitest';
import {
  OutboxEventProcessor,
  type RealtimeEvent,
} from './outbox-processor.js';
import { mapOutboxToDomainEvent } from './outbox-event.mapper.js';
import type {
  OrderRoutingView,
  OutboxRecordView,
  OutboxStorePort,
} from './outbox-store.port.js';
import {
  DomainEventDispatcher,
  type DomainEventObserver,
} from '../../business-processes/application/events/event-dispatcher.js';
import type { InboxPort } from '../../business-processes/application/events/observer-ports.js';
import { OrderHistoryObserver } from '../../business-processes/application/observers/order-history.observer.js';
import { AnalyticsObserver } from '../../business-processes/application/observers/analytics.observer.js';
import { KitchenQueueObserver } from '../../business-processes/application/observers/kitchen-queue.observer.js';
import type { OrderHistoryPort } from '../../business-processes/application/events/observer-ports.js';
import type { AnalyticsPort } from '../../business-processes/application/events/observer-ports.js';
import type { KitchenQueuePort } from '../../business-processes/application/events/observer-ports.js';
import {
  ProcessExecutionRecorder,
  type ProcessExecutionPort,
  type ProcessStepRecord,
} from '../../business-processes/application/process-execution-recorder.js';

// ---------- in-memory реализации портов (только для unit-тестов) ----------

interface MutableOutboxRecord {
  id: string;
  aggregateType: string;
  aggregateId: string;
  eventType: string;
  payload: unknown;
  status: 'PENDING' | 'PUBLISHED' | 'FAILED';
  attempts: number;
  availableAt: Date;
  lastError: string | null;
  createdAt: Date;
}

class InMemoryOutboxStore implements OutboxStorePort {
  readonly records: MutableOutboxRecord[] = [];
  readonly routing = new Map<string, OrderRoutingView>();
  readonly calls: string[] = [];
  /** Точки отказа для fault injection. */
  failOnMarkPublished = false;

  addRecord(input: Partial<MutableOutboxRecord> & { id: string }): void {
    this.records.push({
      aggregateType: 'Order',
      aggregateId: 'order-1',
      eventType: 'OrderCreated',
      payload: {},
      status: 'PENDING',
      attempts: 0,
      availableAt: new Date('2026-12-09T10:00:00Z'),
      lastError: null,
      createdAt: new Date('2026-12-09T10:00:00Z'),
      ...input,
    });
  }

  claimPendingBatch(input: { now: Date; leaseUntil: Date; limit: number }): Promise<OutboxRecordView[]> {
    const claimed: OutboxRecordView[] = [];
    for (const record of this.records) {
      if (claimed.length >= input.limit) break;
      if (record.status !== 'PENDING' || record.availableAt > input.now) continue;
      // Атомарный lease: событие уходит из доступных до конца обработки.
      record.availableAt = input.leaseUntil;
      record.attempts += 1;
      claimed.push({ ...record });
    }
    return Promise.resolve(claimed);
  }

  markPublished(id: string, _publishedAt: Date): Promise<boolean> {
    if (this.failOnMarkPublished) {
      return Promise.reject(new Error('сбой БД при markPublished'));
    }
    const record = this.records.find((r) => r.id === id);
    if (!record || record.status !== 'PENDING') return Promise.resolve(false);
    record.status = 'PUBLISHED';
    this.calls.push(`published:${id}`);
    return Promise.resolve(true);
  }

  rescheduleForRetry(id: string, errorMessage: string, availableAt: Date): Promise<void> {
    const record = this.records.find((r) => r.id === id);
    if (record && record.status === 'PENDING') {
      record.lastError = errorMessage;
      record.availableAt = availableAt;
    }
    this.calls.push(`reschedule:${id}`);
    return Promise.resolve();
  }

  loadOrderRouting(_aggregateType: string, aggregateId: string): Promise<OrderRoutingView | null> {
    return Promise.resolve(this.routing.get(aggregateId) ?? null);
  }
}

class InMemoryInbox implements InboxPort {
  readonly processed = new Set<string>();
  hasProcessed(eventId: string, handlerName: string): Promise<boolean> {
    return Promise.resolve(this.processed.has(`${eventId}:${handlerName}`));
  }
  markProcessed(eventId: string, handlerName: string): Promise<void> {
    this.processed.add(`${eventId}:${handlerName}`);
    return Promise.resolve();
  }
  markFailed(): Promise<void> {
    return Promise.resolve();
  }
}

class InMemoryProcessStore implements ProcessExecutionPort {
  readonly steps: ProcessStepRecord[] = [];
  readonly calls: string[] = [];
  failNextAppend = false;

  nextSequenceNo(executionId: string): Promise<number> {
    return Promise.resolve(this.steps.filter((s) => s.executionId === executionId).length + 1);
  }
  appendStep(record: ProcessStepRecord): Promise<void> {
    if (this.failNextAppend) {
      this.failNextAppend = false;
      return Promise.reject(new Error('сбой записи process event'));
    }
    // Идемпотентность, как в Prisma-адаптере: по payload.outboxEventId.
    const outboxEventId = record.payload?.['outboxEventId'];
    if (typeof outboxEventId === 'string') {
      if (this.steps.some((s) => s.payload?.['outboxEventId'] === outboxEventId)) {
        return Promise.resolve();
      }
    }
    this.steps.push(record);
    this.calls.push(`visit:${record.elementId}`);
    return Promise.resolve();
  }
  listSteps(executionId: string): Promise<ProcessStepRecord[]> {
    return Promise.resolve(this.steps.filter((s) => s.executionId === executionId));
  }
}

const NOW = new Date('2026-12-09T10:00:00Z');

function routing(): OrderRoutingView {
  return {
    orderId: 'order-1',
    orderNumber: 'A-100',
    customerId: 'customer-1',
    courierId: null,
    totalMinor: 177_000,
    status: 'CREATED',
  };
}

function buildProcessor(options: {
  store: InMemoryOutboxStore;
  observers: DomainEventObserver[];
  inbox?: InboxPort;
  processStore: InMemoryProcessStore;
}) {
  const dispatcher = new DomainEventDispatcher(options.observers, options.inbox ?? new InMemoryInbox(), {
    maxAttempts: 1,
    sleep: () => Promise.resolve(),
  });
  const recorder = new ProcessExecutionRecorder(options.processStore, () => NOW);
  const processor = new OutboxEventProcessor(options.store, dispatcher, recorder, {
    now: () => NOW,
    leaseMs: 30_000,
    baseRetryDelayMs: 1_000,
  });
  return { processor, dispatcher, recorder };
}

describe('OutboxEventProcessor', () => {
  it('успешный путь: observers → process event ДО PUBLISHED → SSE ПОСЛЕ', async () => {
    const store = new InMemoryOutboxStore();
    store.routing.set('order-1', routing());
    store.addRecord({
      id: 'evt-1',
      eventType: 'OrderCreated',
      payload: { orderId: 'order-1', total: 177_000, version: 1 },
    });
    const processStore = new InMemoryProcessStore();
    const history: string[] = [];
    const orderHistory: OrderHistoryPort = {
      append: (entry) => {
        history.push(entry.toStatus);
        return Promise.resolve();
      },
    };
    const analyticsEvents: string[] = [];
    const analytics: AnalyticsPort = {
      track: (command) => {
        analyticsEvents.push(command.eventName);
        return Promise.resolve();
      },
    };
    const { processor } = buildProcessor({
      store,
      processStore,
      observers: [
        new AnalyticsObserver(analytics),
        new OrderHistoryObserver(orderHistory),
      ],
    });
    const published: RealtimeEvent[] = [];
    processor.publishedEvents.subscribe((event) => published.push(event));

    const count = await processor.processPending();

    expect(count).toBe(1);
    // Process event записан до markPublished, SSE — после.
    expect(processStore.calls).toEqual(['visit:Task_SozdanieZakaza']);
    expect(store.calls).toEqual(['published:evt-1']);
    expect(published).toHaveLength(1);
    expect(published[0]).toMatchObject({
      id: 'evt-1',
      type: 'OrderCreated',
      customerId: 'customer-1',
      orderVersion: 1,
    });
    // OrderCreated не является сменой статуса — история не трогается.
    expect(history).toEqual([]);
    expect(analyticsEvents).toEqual(['ORDER_PLACED']);
  });

  it('fault injection: сбой критичного наблюдателя → retry с attempts/lastError/availableAt, событие НЕ теряется', async () => {
    const store = new InMemoryOutboxStore();
    store.routing.set('order-1', routing());
    store.addRecord({
      id: 'evt-2',
      eventType: 'order.confirmed',
      payload: { orderId: 'order-1', from: 'PENDING_CONFIRMATION', to: 'CONFIRMED', version: 2 },
    });
    const processStore = new InMemoryProcessStore();
    const inbox = new InMemoryInbox();
    let historyCalls = 0;
    const flakyHistory: OrderHistoryPort = {
      append: () => {
        historyCalls += 1;
        return historyCalls === 1
          ? Promise.reject(new Error('БД истории недоступна'))
          : Promise.resolve();
      },
    };
    const analyticsEvents: string[] = [];
    const analytics: AnalyticsPort = {
      track: (c) => {
        analyticsEvents.push(c.eventName);
        return Promise.resolve();
      },
    };
    const { processor } = buildProcessor({
      store,
      processStore,
      inbox,
      observers: [new AnalyticsObserver(analytics), new OrderHistoryObserver(flakyHistory)],
    });
    const published: RealtimeEvent[] = [];
    processor.publishedEvents.subscribe((event) => published.push(event));

    // Первая попытка: критичный наблюдатель падает → reschedule, без SSE.
    expect(await processor.processPending()).toBe(0);
    const record = store.records[0]!;
    expect(record.status).toBe('PENDING');
    expect(record.attempts).toBe(1);
    expect(record.lastError).toContain('БД истории недоступна');
    expect(record.availableAt.getTime()).toBeGreaterThan(NOW.getTime());
    expect(published).toHaveLength(0);

    // Повторный запуск (время «наступило»): событие обрабатывается успешно.
    record.availableAt = NOW;
    expect(await processor.processPending()).toBe(1);
    expect(record.status).toBe('PUBLISHED');
    expect(published).toHaveLength(1);
    // Analytics уже обработан в первой попытке — inbox не даёт дублировать.
    expect(analyticsEvents).toEqual(['ORDER_STATUS_CHANGED']);
    expect(historyCalls).toBe(2); // упал один раз, затем успех
  });

  it('сбой записи process event → повтор; журнал не дублируется при retry', async () => {
    const store = new InMemoryOutboxStore();
    store.routing.set('order-1', routing());
    store.addRecord({ id: 'evt-3', eventType: 'order.ready', payload: { orderId: 'order-1', to: 'READY' } });
    const processStore = new InMemoryProcessStore();
    processStore.failNextAppend = true;
    const { processor } = buildProcessor({ store, processStore, observers: [] });

    expect(await processor.processPending()).toBe(0);
    expect(store.records[0]!.lastError).toContain('сбой записи process event');

    store.records[0]!.availableAt = NOW;
    expect(await processor.processPending()).toBe(1);
    // Process event записан ровно один раз несмотря на повтор.
    expect(processStore.steps).toHaveLength(1);
    expect(processStore.steps[0]?.elementId).toBe('Task_SostoyanieReady');
    expect(processStore.steps[0]?.payload?.['outboxEventId']).toBe('evt-3');
  });

  it('параллельные воркеры не дублируют обработку (lease через availableAt)', async () => {
    const store = new InMemoryOutboxStore();
    store.routing.set('order-1', routing());
    store.addRecord({ id: 'evt-4a', eventType: 'OrderCreated', payload: { total: 100 } });
    store.addRecord({ id: 'evt-4b', eventType: 'OrderCreated', payload: { total: 200 } });
    const processStore = new InMemoryProcessStore();
    const build = () => buildProcessor({ store, processStore, observers: [] }).processor;
    const workerA = build();
    const workerB = build();
    const publishedA: string[] = [];
    const publishedB: string[] = [];
    workerA.publishedEvents.subscribe((e) => publishedA.push(e.id));
    workerB.publishedEvents.subscribe((e) => publishedB.push(e.id));

    await Promise.all([workerA.processPending(), workerB.processPending()]);

    const all = [...publishedA, ...publishedB].sort();
    expect(all).toEqual(['evt-4a', 'evt-4b']); // без дубликатов
    expect(processStore.steps).toHaveLength(2);
  });

  it('повторные визиты BPMN-элементов сохраняются последовательностью (цикл качества)', async () => {
    const store = new InMemoryOutboxStore();
    store.routing.set('order-1', routing());
    store.addRecord({ id: 'evt-5a', eventType: 'order.cooking.completed', payload: { to: 'QUALITY_CHECK' } });
    store.addRecord({ id: 'evt-5b', eventType: 'order.quality.failed', payload: { to: 'COOKING' } });
    store.addRecord({ id: 'evt-5c', eventType: 'order.cooking.completed', payload: { to: 'QUALITY_CHECK' } });
    const processStore = new InMemoryProcessStore();
    const { processor, recorder } = buildProcessor({ store, processStore, observers: [] });

    expect(await processor.processPending()).toBe(3);

    const path = await recorder.getPath('order-1');
    expect(path).toEqual([
      'Task_ProveritKachestvo',
      'Gateway_Sootvetstvuet',
      'Task_ProveritKachestvo',
    ]);
    expect(processStore.steps.map((s) => s.sequenceNo)).toEqual([1, 2, 3]);
    expect(processStore.steps[1]?.gatewayOutcome).toBe('FAILED');
  });

  it('потерянный lease: markPublished=false → событие не уходит в SSE', async () => {
    const store = new InMemoryOutboxStore();
    store.routing.set('order-1', routing());
    store.addRecord({ id: 'evt-6', eventType: 'OrderCreated', payload: {} });
    const processStore = new InMemoryProcessStore();
    // Эмуляция: другой воркер успел опубликовать событие до нашего markPublished.
    store.markPublished = (id, _at) => {
      store.records.find((r) => r.id === id)!.status = 'PUBLISHED';
      return Promise.resolve(false);
    };
    const { processor } = buildProcessor({ store, processStore, observers: [] });
    const published: RealtimeEvent[] = [];
    processor.publishedEvents.subscribe((e) => published.push(e));

    expect(await processor.processPending()).toBe(0);
    expect(published).toHaveLength(0);
  });
});

describe('mapOutboxToDomainEvent', () => {
  const view: OrderRoutingView = routing();
  const base = {
    aggregateType: 'Order',
    aggregateId: 'order-1',
    attempts: 1,
    createdAt: NOW,
  };

  it('OrderCreated → ORDER_PLACED с суммой из payload', () => {
    const event = mapOutboxToDomainEvent(
      { ...base, id: 'e1', eventType: 'OrderCreated', payload: { total: 55_000 } },
      view,
    );
    expect(event).toMatchObject({
      eventType: 'ORDER_PLACED',
      payload: { orderNumber: 'A-100', customerId: 'customer-1', totalMinor: 55_000 },
    });
  });

  it('PaymentSucceeded/PaymentFailed → платёжные события', () => {
    expect(
      mapOutboxToDomainEvent(
        { ...base, id: 'e2', eventType: 'PaymentSucceeded', payload: { paymentId: 'p-1' } },
        view,
      ),
    ).toMatchObject({ eventType: 'PAYMENT_COMPLETED', payload: { paymentId: 'p-1' } });
    expect(
      mapOutboxToDomainEvent(
        { ...base, id: 'e3', eventType: 'PaymentFailed', payload: { paymentId: 'p-1' } },
        view,
      )?.eventType,
    ).toBe('PAYMENT_FAILED');
  });

  it('BPMN-переход с from/to → ORDER_STATUS_CHANGED', () => {
    const event = mapOutboxToDomainEvent(
      { ...base, id: 'e4', eventType: 'order.confirmed', payload: { from: 'PENDING_CONFIRMATION', to: 'CONFIRMED' } },
      view,
    );
    expect(event).toMatchObject({
      eventType: 'ORDER_STATUS_CHANGED',
      payload: { fromStatus: 'PENDING_CONFIRMATION', toStatus: 'CONFIRMED' },
    });
  });

  it('OrderCancelled → ORDER_STATUS_CHANGED в CANCELLED', () => {
    const event = mapOutboxToDomainEvent(
      { ...base, id: 'e5', eventType: 'OrderCancelled', payload: { status: 'CANCELLED', reason: 'DELIVERY_FAILED' } },
      view,
    );
    expect(event).toMatchObject({
      eventType: 'ORDER_STATUS_CHANGED',
      payload: { toStatus: 'CANCELLED', reason: 'DELIVERY_FAILED' },
    });
  });

  it('неизвестные типы и невалидные статусы → null', () => {
    expect(
      mapOutboxToDomainEvent({ ...base, id: 'e6', eventType: 'RefundCompleted', payload: {} }, view),
    ).toBeNull();
    expect(
      mapOutboxToDomainEvent(
        { ...base, id: 'e7', eventType: 'custom', payload: { from: 'X', to: 'NOT_A_STATUS' } },
        view,
      ),
    ).toBeNull();
    expect(
      mapOutboxToDomainEvent(
        { ...base, id: 'e8', aggregateType: 'Payment', eventType: 'OrderCreated', payload: {} },
        view,
      ),
    ).toBeNull();
  });
});
