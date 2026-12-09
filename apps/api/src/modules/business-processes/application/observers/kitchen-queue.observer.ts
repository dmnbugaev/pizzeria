import type { OrderDomainEvent } from '../events/domain-event.js';
import type { DomainEventObserver } from '../events/event-dispatcher.js';
import type { KitchenQueuePort } from '../events/observer-ports.js';

/**
 * Наблюдатель кухонной очереди: ставит подтверждённый заказ
 * в очередь кухни через порт. Некритичный, но с повторами
 * и явным результатом (не fire-and-forget).
 */
export class KitchenQueueObserver implements DomainEventObserver {
  readonly name = 'kitchen-queue-observer';
  readonly critical = false;

  constructor(
    private readonly kitchenQueue: KitchenQueuePort,
    private readonly now: () => Date = () => new Date(),
  ) {}

  supports(event: OrderDomainEvent): boolean {
    return (
      event.eventType === 'ORDER_STATUS_CHANGED' && event.payload.toStatus === 'CONFIRMED'
    );
  }

  async handle(event: OrderDomainEvent): Promise<void> {
    if (!this.supports(event) || event.eventType !== 'ORDER_STATUS_CHANGED') {
      return;
    }
    await this.kitchenQueue.enqueue({
      orderId: event.payload.orderId,
      orderNumber: event.payload.orderNumber,
      enqueuedAt: this.now(),
    });
  }
}
