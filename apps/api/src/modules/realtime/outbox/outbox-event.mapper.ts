import { OrderStatusSchema, type OrderStatus } from '@anime-pizza/contracts';
import type { OrderDomainEvent } from '../../business-processes/application/events/domain-event.js';
import type { OrderRoutingView, OutboxRecordView } from './outbox-store.port.js';

function readPayload(record: OutboxRecordView): Record<string, unknown> {
  return typeof record.payload === 'object' && record.payload !== null
    ? (record.payload as Record<string, unknown>)
    : {};
}

function readStatus(value: unknown): OrderStatus | null {
  const parsed = OrderStatusSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

interface EventBase {
  readonly eventId: string;
  readonly aggregateId: string;
  readonly occurredAt: Date;
}

interface OrderInfo {
  readonly orderId: string;
  readonly orderNumber: string;
  readonly customerId: string;
}

/**
 * Перевод транспортных outbox-событий (eventType/payload продюсеров)
 * в доменные события для DomainEventDispatcher. Неизвестные типы → null
 * (событие всё равно публикуется в SSE и попадает в process-журнал).
 */
export function mapOutboxToDomainEvent(
  record: OutboxRecordView,
  order: OrderRoutingView,
): OrderDomainEvent | null {
  if (record.aggregateType !== 'Order') {
    return null;
  }
  const payload = readPayload(record);
  const base: EventBase = {
    eventId: record.id,
    aggregateId: record.aggregateId,
    occurredAt: record.createdAt,
  };
  const orderInfo: OrderInfo = {
    orderId: order.orderId,
    orderNumber: order.orderNumber,
    customerId: order.customerId,
  };

  switch (record.eventType) {
    case 'OrderCreated':
    case 'OrderPendingConfirmation':
      return {
        ...base,
        eventType: 'ORDER_PLACED',
        payload: {
          ...orderInfo,
          totalMinor: typeof payload['total'] === 'number' ? payload['total'] : order.totalMinor,
        },
      };
    case 'PaymentSucceeded':
      return {
        ...base,
        eventType: 'PAYMENT_COMPLETED',
        payload: {
          ...orderInfo,
          paymentId: typeof payload['paymentId'] === 'string' ? payload['paymentId'] : '',
          amountMinor: order.totalMinor,
        },
      };
    case 'PaymentFailed':
      return {
        ...base,
        eventType: 'PAYMENT_FAILED',
        payload: {
          ...orderInfo,
          paymentId: typeof payload['paymentId'] === 'string' ? payload['paymentId'] : '',
        },
      };
    case 'OrderCancelled':
      return buildStatusChanged(base, orderInfo, payload, 'CANCELLED', order.status);
    default:
      break;
  }

  // BPMN-переходы order-management несут from/to в payload.
  if (payload['from'] !== undefined && payload['to'] !== undefined) {
    return buildStatusChanged(base, orderInfo, payload, undefined, order.status);
  }
  return null;
}

function buildStatusChanged(
  base: EventBase,
  orderInfo: OrderInfo,
  payload: Record<string, unknown>,
  forcedTo: string | undefined,
  fallbackFrom: string,
): OrderDomainEvent | null {
  const to = readStatus(forcedTo ?? payload['to'] ?? payload['status']);
  if (to === null) {
    return null;
  }
  const from = readStatus(payload['from']) ?? readStatus(fallbackFrom) ?? 'CREATED';
  const reason = typeof payload['reason'] === 'string' ? payload['reason'] : undefined;
  return {
    ...base,
    eventType: 'ORDER_STATUS_CHANGED',
    payload: {
      ...orderInfo,
      fromStatus: from,
      toStatus: to,
      ...(reason !== undefined ? { reason } : {}),
    },
  };
}
