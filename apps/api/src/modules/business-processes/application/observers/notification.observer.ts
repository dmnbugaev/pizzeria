import type { NotificationService } from '../../../notifications/notification.service.js';
import type { NotificationRepositoryPort } from '../../../notifications/domain/notification-repository.port.js';
import type { OrderEventType } from '../../../notifications/domain/order-notification.templates.js';
import type { OrderDomainEvent } from '../events/domain-event.js';
import type { DomainEventObserver } from '../events/event-dispatcher.js';

const STATUS_EVENT_MAP: Readonly<Record<string, OrderEventType>> = {
  CONFIRMED: 'ORDER_CONFIRMED',
  COOKING: 'ORDER_COOKING',
  READY: 'ORDER_READY',
  DELIVERING: 'ORDER_DELIVERING',
  COMPLETED: 'ORDER_COMPLETED',
  CANCELLED: 'ORDER_CANCELLED',
  REJECTED: 'ORDER_CANCELLED',
};

/**
 * Наблюдатель уведомлений: переводит доменные события заказа
 * в русскоязычные уведомления клиенту (in-app по умолчанию).
 * Некритичный: сбой доставки не блокирует остальных наблюдателей,
 * дедупликация выполняется по dedupeKey провайдера.
 */
export class NotificationObserver implements DomainEventObserver {
  readonly name = 'notification-observer';
  readonly critical = false;

  constructor(
    private readonly notifications: NotificationService,
    private readonly repository?: NotificationRepositoryPort,
  ) {}

  supports(event: OrderDomainEvent): boolean {
    return this.mapEvent(event) !== null;
  }

  async handle(event: OrderDomainEvent): Promise<void> {
    const mapped = this.mapEvent(event);
    if (!mapped) {
      return;
    }
    if (await this.repository?.hasOrderEvent?.(mapped.orderId, mapped.eventType)) {
      return;
    }
    await this.notifications.notifyOrderEvent({
      orderId: mapped.orderId,
      recipientId: mapped.customerId,
      channels: ['IN_APP'],
      eventType: mapped.eventType,
      context: mapped.context,
      dedupeKey: `order:${mapped.orderId}:${mapped.eventType}:${event.eventId}`,
    });
  }

  private mapEvent(event: OrderDomainEvent): {
    orderId: string;
    customerId: string;
    eventType: OrderEventType;
    context: { orderNumber: string; totalMinor?: number; reason?: string };
  } | null {
    switch (event.eventType) {
      case 'ORDER_PLACED':
        return {
          orderId: event.payload.orderId,
          customerId: event.payload.customerId,
          eventType: 'ORDER_PLACED',
          context: {
            orderNumber: event.payload.orderNumber,
            totalMinor: event.payload.totalMinor,
          },
        };
      case 'PAYMENT_COMPLETED':
        return {
          orderId: event.payload.orderId,
          customerId: event.payload.customerId,
          eventType: 'PAYMENT_SUCCEEDED',
          context: {
            orderNumber: event.payload.orderNumber,
            totalMinor: event.payload.amountMinor,
          },
        };
      case 'PAYMENT_FAILED':
        return {
          orderId: event.payload.orderId,
          customerId: event.payload.customerId,
          eventType: 'PAYMENT_FAILED',
          context: {
            orderNumber: event.payload.orderNumber,
            ...(event.payload.failureMessage !== undefined
              ? { reason: event.payload.failureMessage }
              : {}),
          },
        };
      case 'ORDER_STATUS_CHANGED': {
        const eventType = STATUS_EVENT_MAP[event.payload.toStatus];
        if (!eventType) {
          return null;
        }
        return {
          orderId: event.payload.orderId,
          customerId: event.payload.customerId,
          eventType,
          context: {
            orderNumber: event.payload.orderNumber,
            ...(event.payload.reason !== undefined ? { reason: event.payload.reason } : {}),
          },
        };
      }
    }
  }
}
