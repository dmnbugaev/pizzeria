export const ORDER_STATUSES = [
  'CREATED',
  'PENDING_PAYMENT',
  'PAYMENT_FAILED',
  'PENDING_CONFIRMATION',
  'CONFIRMED',
  'COOKING',
  'QUALITY_CHECK',
  'REQUIRES_RESOLUTION',
  'PACKAGING',
  'READY',
  'DELIVERING',
  'COMPLETED',
  'REJECTED',
  'CANCELLED',
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

export type PaymentStatus = 'UNPAID' | 'PENDING' | 'PAID' | 'REFUNDED';
export type FulfillmentType = 'DELIVERY' | 'PICKUP';
export type OrderRole = 'CUSTOMER' | 'ADMIN' | 'KITCHEN' | 'COURIER' | 'SYSTEM';

export interface OrderActor {
  readonly id: string;
  readonly roles: readonly OrderRole[];
}

export type OrderAction =
  | 'REQUEST_PAYMENT'
  | 'SUBMIT_FOR_CONFIRMATION'
  | 'PAYMENT_SUCCEEDED'
  | 'PAYMENT_FAILED'
  | 'RETRY_PAYMENT'
  | 'CONFIRM'
  | 'REJECT'
  | 'CANCEL'
  | 'START_COOKING'
  | 'RAISE_ISSUE'
  | 'COMPLETE_COOKING'
  | 'QUALITY_PASSED'
  | 'QUALITY_FAILED'
  | 'RESOLVE_ISSUE'
  | 'MARK_READY'
  | 'ASSIGN_COURIER'
  | 'CONFIRM_PICKUP'
  | 'COMPLETE_DELIVERY'
  | 'INITIATE_REFUND';

export interface OrderActionDefinition {
  readonly allowedRoles: readonly OrderRole[];
  readonly bpmnEventId: string;
  readonly requiresReason: boolean;
}

const definition = (
  allowedRoles: readonly OrderRole[],
  bpmnEventId: string,
  requiresReason = false,
): OrderActionDefinition =>
  Object.freeze({ allowedRoles: Object.freeze(allowedRoles), bpmnEventId, requiresReason });

/** Action-level RBAC and process metadata, independent from state transition rules. */
export const ORDER_ACTION_DEFINITIONS: Readonly<Record<OrderAction, OrderActionDefinition>> =
  Object.freeze({
    REQUEST_PAYMENT: definition(['CUSTOMER', 'ADMIN'], 'order.payment.requested'),
    SUBMIT_FOR_CONFIRMATION: definition(['CUSTOMER', 'ADMIN'], 'order.confirmation.requested'),
    PAYMENT_SUCCEEDED: definition(['SYSTEM'], 'order.payment.succeeded'),
    PAYMENT_FAILED: definition(['SYSTEM'], 'order.payment.failed', true),
    RETRY_PAYMENT: definition(['CUSTOMER', 'ADMIN'], 'order.payment.retry.requested'),
    CONFIRM: definition(['ADMIN'], 'order.confirmed'),
    REJECT: definition(['ADMIN'], 'order.rejected', true),
    CANCEL: definition(['CUSTOMER', 'ADMIN'], 'order.cancelled', true),
    START_COOKING: definition(['KITCHEN', 'ADMIN'], 'order.cooking.started'),
    RAISE_ISSUE: definition(['KITCHEN', 'ADMIN'], 'order.issue.raised', true),
    COMPLETE_COOKING: definition(['KITCHEN', 'ADMIN'], 'order.cooking.completed'),
    QUALITY_PASSED: definition(['KITCHEN', 'ADMIN'], 'order.quality.passed'),
    QUALITY_FAILED: definition(['KITCHEN', 'ADMIN'], 'order.quality.failed', true),
    RESOLVE_ISSUE: definition(['ADMIN'], 'order.issue.resolved', true),
    MARK_READY: definition(['KITCHEN', 'ADMIN'], 'order.ready'),
    ASSIGN_COURIER: definition(['COURIER', 'ADMIN'], 'order.courier.assigned'),
    CONFIRM_PICKUP: definition(['CUSTOMER', 'ADMIN'], 'order.pickup.confirmed'),
    COMPLETE_DELIVERY: definition(['COURIER', 'ADMIN'], 'order.delivery.completed'),
    INITIATE_REFUND: definition(['ADMIN'], 'order.refund.initiated', true),
  });

export interface OrderActionInput {
  readonly actor: OrderActor;
  readonly reason?: string;
  readonly metadata?: Readonly<Record<string, string>>;
}

export interface OrderTransition {
  readonly orderId: string;
  readonly from: OrderStatus;
  readonly to: OrderStatus;
  readonly action: OrderAction;
  readonly bpmnEventId: string;
  readonly actorId: string;
  readonly reason?: string;
  readonly metadata: Readonly<Record<string, string>>;
  readonly version: number;
}

export class OrderDomainError extends Error {
  public constructor(
    message: string,
    public readonly code:
      | 'INVALID_TRANSITION'
      | 'ACTION_FORBIDDEN'
      | 'PRECONDITION_FAILED'
      | 'INVALID_ACTION_METADATA'
      | 'UNKNOWN_STATE',
  ) {
    super(message);
    this.name = 'OrderDomainError';
  }
}
