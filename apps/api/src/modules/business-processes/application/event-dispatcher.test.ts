import { describe, expect, it } from 'vitest';
import { DomainEventCollector, type OrderDomainEvent } from './events/domain-event.js';
import {
  CriticalObserverError,
  DomainEventDispatcher,
  type DomainEventObserver,
} from './events/event-dispatcher.js';
import type {
  AnalyticsPort,
  AnalyticsTrackCommand,
  InboxPort,
  KitchenQueueItem,
  KitchenQueuePort,
  OrderHistoryEntry,
  OrderHistoryPort,
} from './events/observer-ports.js';
import { NotificationObserver } from './observers/notification.observer.js';
import { AnalyticsObserver } from './observers/analytics.observer.js';
import { OrderHistoryObserver } from './observers/order-history.observer.js';
import { KitchenQueueObserver } from './observers/kitchen-queue.observer.js';
import { NotificationService } from '../../notifications/notification.service.js';
import { InAppNotificationProvider } from '../../notifications/in-app-notification.provider.js';
import type {
  DeliveryAttemptRecord,
  NewNotificationRecord,
  NotificationRepositoryPort,
  StoredNotification,
  StoredNotificationStatus,
} from '../../notifications/domain/notification-repository.port.js';

class InMemoryInbox implements InboxPort {
  readonly processed = new Set<string>();
  readonly failed: Array<{ eventId: string; handler: string; error: string }> = [];

  hasProcessed(eventId: string, handlerName: string): Promise<boolean> {
    return Promise.resolve(this.processed.has(`${eventId}:${handlerName}`));
  }
  markProcessed(eventId: string, handlerName: string): Promise<void> {
    this.processed.add(`${eventId}:${handlerName}`);
    return Promise.resolve();
  }
  markFailed(eventId: string, handlerName: string, errorMessage: string): Promise<void> {
    this.failed.push({ eventId, handler: handlerName, error: errorMessage });
    return Promise.resolve();
  }
}

class InMemoryHistory implements OrderHistoryPort {
  readonly entries: OrderHistoryEntry[] = [];
  append(entry: OrderHistoryEntry): Promise<void> {
    this.entries.push(entry);
    return Promise.resolve();
  }
}

class InMemoryAnalytics implements AnalyticsPort {
  readonly tracked: AnalyticsTrackCommand[] = [];
  track(command: AnalyticsTrackCommand): Promise<void> {
    this.tracked.push(command);
    return Promise.resolve();
  }
}

class InMemoryKitchenQueue implements KitchenQueuePort {
  readonly items: KitchenQueueItem[] = [];
  enqueue(item: KitchenQueueItem): Promise<void> {
    this.items.push(item);
    return Promise.resolve();
  }
}

class InMemoryNotificationRepository implements NotificationRepositoryPort {
  readonly notifications: StoredNotification[] = [];
  readonly attempts: DeliveryAttemptRecord[] = [];
  private sequence = 0;

  findByDedupeKey(userId: string, dedupeKey: string): Promise<StoredNotification | null> {
    return Promise.resolve(
      this.notifications.find((n) => n.userId === userId && n.dedupeKey === dedupeKey) ?? null,
    );
  }
  createNotification(record: NewNotificationRecord): Promise<StoredNotification> {
    this.sequence += 1;
    const stored: StoredNotification = {
      id: `ntf-${this.sequence}`,
      userId: record.userId,
      orderId: record.orderId ?? null,
      channel: record.channel,
      title: record.title,
      body: record.body,
      dedupeKey: record.dedupeKey,
      status: 'PENDING',
      createdAt: new Date('2026-12-08T12:00:00Z'),
    };
    this.notifications.push(stored);
    return Promise.resolve(stored);
  }
  nextAttemptNo(notificationId: string): Promise<number> {
    return Promise.resolve(
      this.attempts.filter((a) => a.notificationId === notificationId).length + 1,
    );
  }
  recordAttempt(record: DeliveryAttemptRecord): Promise<void> {
    this.attempts.push(record);
    return Promise.resolve();
  }
  updateStatus(notificationId: string, status: StoredNotificationStatus): Promise<void> {
    const found = this.notifications.find((n) => n.id === notificationId);
    if (found) {
      (found as { status: StoredNotificationStatus }).status = status;
    }
    return Promise.resolve();
  }
}

function statusChangedEvent(overrides: Partial<{
  eventId: string;
  toStatus: 'CONFIRMED' | 'COOKING' | 'COMPLETED';
}> = {}): OrderDomainEvent {
  return {
    eventId: overrides.eventId ?? 'evt-1',
    eventType: 'ORDER_STATUS_CHANGED',
    aggregateId: 'order-1',
    occurredAt: new Date('2026-12-08T12:00:00Z'),
    payload: {
      orderId: 'order-1',
      orderNumber: 'A-1',
      customerId: 'user-1',
      fromStatus: 'PENDING_CONFIRMATION',
      toStatus: overrides.toStatus ?? 'CONFIRMED',
    },
  };
}

function buildDispatcher(options: {
  inbox?: InboxPort;
  history?: InMemoryHistory;
  analytics?: InMemoryAnalytics;
  kitchen?: InMemoryKitchenQueue;
  notifications?: InMemoryNotificationRepository;
  sleep?: (ms: number) => Promise<void>;
}) {
  const history = options.history ?? new InMemoryHistory();
  const analytics = options.analytics ?? new InMemoryAnalytics();
  const kitchen = options.kitchen ?? new InMemoryKitchenQueue();
  const notificationRepo = options.notifications ?? new InMemoryNotificationRepository();
  const notificationService = new NotificationService([
    new InAppNotificationProvider(notificationRepo),
  ]);
  const observers: DomainEventObserver[] = [
    new NotificationObserver(notificationService),
    new AnalyticsObserver(analytics),
    new OrderHistoryObserver(history),
    new KitchenQueueObserver(kitchen),
  ];
  const dispatcher = new DomainEventDispatcher(observers, options.inbox ?? new InMemoryInbox(), {
    ...(options.sleep !== undefined ? { sleep: options.sleep } : {}),
    retryDelayMs: 1,
  });
  return { dispatcher, history, analytics, kitchen, notificationRepo };
}

describe('DomainEventDispatcher', () => {
  it('публикует события, накопленные коллектором, после коммита', async () => {
    const collector = new DomainEventCollector();
    collector.record(statusChangedEvent());
    expect(collector.pendingCount).toBe(1);

    const { dispatcher, history, analytics, kitchen, notificationRepo } = buildDispatcher({});
    const results = await dispatcher.dispatchAfterCommit(collector.drain());

    expect(collector.pendingCount).toBe(0);
    expect(results).toHaveLength(4);
    expect(results.every((r) => r.status === 'PROCESSED')).toBe(true);
    // Каждый наблюдатель получил свой эффект.
    expect(history.entries).toEqual([
      { orderId: 'order-1', fromStatus: 'PENDING_CONFIRMATION', toStatus: 'CONFIRMED' },
    ]);
    expect(analytics.tracked[0]?.eventName).toBe('ORDER_STATUS_CHANGED');
    expect(kitchen.items[0]?.orderId).toBe('order-1');
    expect(notificationRepo.notifications[0]?.title).toBe('Заказ подтверждён');
  });

  it('идемпотентный inbox: повторная публикация события → DUPLICATE без повторных эффектов', async () => {
    const inbox = new InMemoryInbox();
    const { dispatcher, history } = buildDispatcher({ inbox });
    const event = statusChangedEvent();

    await dispatcher.dispatchAfterCommit([event]);
    const second = await dispatcher.dispatchAfterCommit([event]);

    expect(second.every((r) => r.status === 'DUPLICATE')).toBe(true);
    expect(history.entries).toHaveLength(1);
  });

  it('повторяет временные сбои и возвращает результат с числом попыток', async () => {
    let failures = 2;
    const flakyHistory: OrderHistoryPort = {
      append: () => {
        if (failures > 0) {
          failures -= 1;
          return Promise.reject(new Error('временный сбой БД'));
        }
        return Promise.resolve();
      },
    };
    const history = new InMemoryHistory();
    void history;
    const sleepCalls: number[] = [];
    const observers: DomainEventObserver[] = [
      { name: 'flaky-history', critical: true, supports: () => true, handle: (e) => flakyHistory.append({ orderId: e.aggregateId, fromStatus: null, toStatus: 'X' }) },
    ];
    const dispatcher = new DomainEventDispatcher(observers, new InMemoryInbox(), {
      maxAttempts: 3,
      retryDelayMs: 5,
      sleep: (ms) => {
        sleepCalls.push(ms);
        return Promise.resolve();
      },
    });

    const results = await dispatcher.dispatchAfterCommit([statusChangedEvent()]);

    expect(results[0]).toMatchObject({ status: 'PROCESSED', attempts: 3 });
    expect(sleepCalls).toEqual([5, 5]);
  });

  it('критичный наблюдатель: исчерпание повторов → CriticalObserverError (не fire-and-forget)', async () => {
    const observers: DomainEventObserver[] = [
      {
        name: 'critical-history',
        critical: true,
        supports: () => true,
        handle: () => Promise.reject(new Error('БД недоступна')),
      },
    ];
    const inbox = new InMemoryInbox();
    const dispatcher = new DomainEventDispatcher(observers, inbox, {
      maxAttempts: 2,
      sleep: () => Promise.resolve(),
    });

    const error = await dispatcher
      .dispatchAfterCommit([statusChangedEvent()])
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(CriticalObserverError);
    expect((error as CriticalObserverError).observerName).toBe('critical-history');
    expect(inbox.failed).toHaveLength(1);
  });

  it('сбой некритичного наблюдателя не блокирует остальных и фиксируется в результате', async () => {
    const history = new InMemoryHistory();
    const observers: DomainEventObserver[] = [
      {
        name: 'broken-analytics',
        critical: false,
        supports: () => true,
        handle: () => Promise.reject(new Error('сервис аналитики недоступен')),
      },
      new OrderHistoryObserver(history),
    ];
    const dispatcher = new DomainEventDispatcher(observers, new InMemoryInbox(), {
      maxAttempts: 2,
      sleep: () => Promise.resolve(),
    });

    const results = await dispatcher.dispatchAfterCommit([statusChangedEvent()]);

    expect(results[0]).toMatchObject({ status: 'FAILED', attempts: 2 });
    expect(results[1]).toMatchObject({ status: 'PROCESSED', observer: 'order-history-observer' });
    expect(history.entries).toHaveLength(1);
  });

  it('наблюдатели получают только поддерживаемые события', async () => {
    const { dispatcher, history, kitchen } = buildDispatcher({});

    await dispatcher.dispatchAfterCommit([statusChangedEvent({ toStatus: 'COMPLETED' })]);

    expect(history.entries[0]?.toStatus).toBe('COMPLETED');
    // Кухонная очередь реагирует только на CONFIRMED.
    expect(kitchen.items).toHaveLength(0);
  });
});
