import type { OrderStatus } from '@anime-pizza/contracts';

/**
 * Доменные события заказа. Публикуются ТОЛЬКО после успешного коммита
 * транзакции (см. DomainEventCollector / DomainEventDispatcher).
 */

export interface DomainEventBase {
  /** Уникальный id события (UUID) — основа идемпотентного inbox. */
  readonly eventId: string;
  readonly eventType: string;
  readonly aggregateId: string;
  readonly occurredAt: Date;
}

export interface OrderPlacedEvent extends DomainEventBase {
  readonly eventType: 'ORDER_PLACED';
  readonly payload: {
    readonly orderId: string;
    readonly orderNumber: string;
    readonly customerId: string;
    readonly totalMinor: number;
  };
}

export interface OrderStatusChangedEvent extends DomainEventBase {
  readonly eventType: 'ORDER_STATUS_CHANGED';
  readonly payload: {
    readonly orderId: string;
    readonly orderNumber: string;
    readonly customerId: string;
    readonly fromStatus: OrderStatus;
    readonly toStatus: OrderStatus;
    readonly reason?: string;
  };
}

export interface PaymentCompletedEvent extends DomainEventBase {
  readonly eventType: 'PAYMENT_COMPLETED';
  readonly payload: {
    readonly orderId: string;
    readonly orderNumber: string;
    readonly customerId: string;
    readonly paymentId: string;
    readonly amountMinor: number;
  };
}

export interface PaymentFailedEvent extends DomainEventBase {
  readonly eventType: 'PAYMENT_FAILED';
  readonly payload: {
    readonly orderId: string;
    readonly orderNumber: string;
    readonly customerId: string;
    readonly paymentId: string;
    readonly failureMessage?: string;
  };
}

export type OrderDomainEvent =
  | OrderPlacedEvent
  | OrderStatusChangedEvent
  | PaymentCompletedEvent
  | PaymentFailedEvent;

/**
 * Коллектор событий единицы работы: события накапливаются во время
 * транзакции и забираются для публикации ПОСЛЕ успешного коммита.
 * При откате транзакции коллектор просто отбрасывается.
 */
export class DomainEventCollector {
  private readonly events: OrderDomainEvent[] = [];

  record(event: OrderDomainEvent): void {
    this.events.push(event);
  }

  /** Извлечь накопленные события (вызывается после successful commit). */
  drain(): readonly OrderDomainEvent[] {
    return this.events.splice(0, this.events.length);
  }

  get pendingCount(): number {
    return this.events.length;
  }
}
