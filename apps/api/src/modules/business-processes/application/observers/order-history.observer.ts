import type { OrderDomainEvent } from '../events/domain-event.js';
import type { DomainEventObserver } from '../events/event-dispatcher.js';
import type { OrderHistoryPort } from '../events/observer-ports.js';

/**
 * Наблюдатель истории заказа: фиксирует каждую смену статуса
 * (соответствует модели Prisma OrderStatusHistory).
 *
 * КРИТИЧНЫЙ: история статусов — юридически значимый след заказа,
 * поэтому обработка НЕ fire-and-forget: диспетчер повторяет попытки,
 * а при исчерпании повторов выбрасывает CriticalObserverError.
 */
export class OrderHistoryObserver implements DomainEventObserver {
  readonly name = 'order-history-observer';
  readonly critical = true;

  constructor(private readonly history: OrderHistoryPort) {}

  supports(event: OrderDomainEvent): boolean {
    return event.eventType === 'ORDER_STATUS_CHANGED';
  }

  async handle(event: OrderDomainEvent): Promise<void> {
    if (event.eventType !== 'ORDER_STATUS_CHANGED') {
      return;
    }
    await this.history.append({
      orderId: event.payload.orderId,
      fromStatus: event.payload.fromStatus,
      toStatus: event.payload.toStatus,
      ...(event.payload.reason !== undefined ? { reason: event.payload.reason } : {}),
    });
  }
}
