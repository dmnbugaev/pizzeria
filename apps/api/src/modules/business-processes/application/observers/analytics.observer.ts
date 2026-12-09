import type { OrderDomainEvent } from '../events/domain-event.js';
import type { DomainEventObserver } from '../events/event-dispatcher.js';
import type { AnalyticsPort } from '../events/observer-ports.js';

/**
 * Наблюдатель аналитики: отправляет события заказа во внешнюю систему
 * аналитики через порт. Некритичный: потеря события аналитики не влияет
 * на целостность заказа, сбой фиксируется в результате диспетчера.
 */
export class AnalyticsObserver implements DomainEventObserver {
  readonly name = 'analytics-observer';
  readonly critical = false;

  constructor(private readonly analytics: AnalyticsPort) {}

  supports(_event: OrderDomainEvent): boolean {
    return true;
  }

  async handle(event: OrderDomainEvent): Promise<void> {
    await this.analytics.track({
      eventName: event.eventType,
      orderId: event.aggregateId,
      properties: this.extractProperties(event),
    });
  }

  private extractProperties(event: OrderDomainEvent): Record<string, string | number> {
    switch (event.eventType) {
      case 'ORDER_PLACED':
        return {
          orderNumber: event.payload.orderNumber,
          totalMinor: event.payload.totalMinor,
        };
      case 'ORDER_STATUS_CHANGED':
        return {
          orderNumber: event.payload.orderNumber,
          fromStatus: event.payload.fromStatus,
          toStatus: event.payload.toStatus,
        };
      case 'PAYMENT_COMPLETED':
        return {
          orderNumber: event.payload.orderNumber,
          amountMinor: event.payload.amountMinor,
        };
      case 'PAYMENT_FAILED':
        return { orderNumber: event.payload.orderNumber };
    }
  }
}
