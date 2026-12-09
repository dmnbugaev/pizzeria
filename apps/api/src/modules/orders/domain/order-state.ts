import type { FulfillmentType, OrderAction, OrderStatus, PaymentStatus } from './order-types.js';
import { OrderDomainError } from './order-types.js';

export interface OrderStateView {
  readonly paymentStatus: PaymentStatus;
  readonly fulfillmentType: FulfillmentType;
}

export interface TransitionDecision {
  readonly to: OrderStatus;
  readonly paymentStatus?: PaymentStatus;
}

interface TransitionRule {
  readonly action: OrderAction;
  readonly target: OrderStatus;
  readonly guard?: (order: OrderStateView) => void;
  readonly paymentStatus?: PaymentStatus;
}

const rule = (
  action: OrderAction,
  target: OrderStatus,
  options: Pick<TransitionRule, 'guard' | 'paymentStatus'> = {},
): TransitionRule => Object.freeze({ action, target, ...options });

function requireDelivery(order: OrderStateView): void {
  if (order.fulfillmentType !== 'DELIVERY') {
    throw new OrderDomainError(
      'Courier assignment requires DELIVERY fulfillment',
      'PRECONDITION_FAILED',
    );
  }
}

function requirePaidPickup(order: OrderStateView): void {
  if (order.fulfillmentType !== 'PICKUP') {
    throw new OrderDomainError(
      'Pickup completion requires PICKUP fulfillment',
      'PRECONDITION_FAILED',
    );
  }
  requirePaid(order);
}

function requirePaid(order: OrderStateView): void {
  if (order.paymentStatus !== 'PAID') {
    throw new OrderDomainError('Completion requires PAID payment', 'PRECONDITION_FAILED');
  }
}

/** Base State: concrete subclasses declare their outgoing transitions, not a central switch. */
export abstract class OrderState {
  protected constructor(
    public readonly status: OrderStatus,
    private readonly rules: readonly TransitionRule[],
  ) {}

  public can(action: OrderAction): boolean {
    return this.rules.some((candidate) => candidate.action === action);
  }

  public handle(action: OrderAction, order: OrderStateView): TransitionDecision {
    const selected = this.rules.find((candidate) => candidate.action === action);
    if (selected === undefined) {
      throw new OrderDomainError(
        `Action ${action} is not allowed in state ${this.status}`,
        'INVALID_TRANSITION',
      );
    }

    selected.guard?.(order);
    return Object.freeze({
      to: selected.target,
      ...(selected.paymentStatus !== undefined ? { paymentStatus: selected.paymentStatus } : {}),
    });
  }
}

export class CreatedState extends OrderState {
  public constructor() {
    super('CREATED', [
      rule('REQUEST_PAYMENT', 'PENDING_PAYMENT', { paymentStatus: 'PENDING' }),
      rule('SUBMIT_FOR_CONFIRMATION', 'PENDING_CONFIRMATION'),
      rule('CANCEL', 'CANCELLED'),
    ]);
  }
}

export class PendingPaymentState extends OrderState {
  public constructor() {
    super('PENDING_PAYMENT', [
      rule('PAYMENT_SUCCEEDED', 'PENDING_CONFIRMATION', { paymentStatus: 'PAID' }),
      rule('PAYMENT_FAILED', 'PAYMENT_FAILED', { paymentStatus: 'UNPAID' }),
      rule('CANCEL', 'CANCELLED'),
    ]);
  }
}

export class PaymentFailedState extends OrderState {
  public constructor() {
    super('PAYMENT_FAILED', [
      rule('RETRY_PAYMENT', 'PENDING_PAYMENT', { paymentStatus: 'PENDING' }),
      rule('CANCEL', 'CANCELLED'),
    ]);
  }
}

export class PendingConfirmationState extends OrderState {
  public constructor() {
    super('PENDING_CONFIRMATION', [
      rule('CONFIRM', 'CONFIRMED'),
      rule('REJECT', 'REJECTED'),
      rule('CANCEL', 'CANCELLED'),
    ]);
  }
}

export class ConfirmedState extends OrderState {
  public constructor() {
    super('CONFIRMED', [
      rule('START_COOKING', 'COOKING'),
      rule('RAISE_ISSUE', 'REQUIRES_RESOLUTION'),
      rule('CANCEL', 'CANCELLED'),
    ]);
  }
}

export class CookingState extends OrderState {
  public constructor() {
    super('COOKING', [
      rule('COMPLETE_COOKING', 'QUALITY_CHECK'),
      rule('RAISE_ISSUE', 'REQUIRES_RESOLUTION'),
      rule('CANCEL', 'CANCELLED'),
    ]);
  }
}

export class QualityCheckState extends OrderState {
  public constructor() {
    super('QUALITY_CHECK', [
      rule('QUALITY_FAILED', 'COOKING'),
      rule('QUALITY_PASSED', 'PACKAGING'),
      rule('RAISE_ISSUE', 'REQUIRES_RESOLUTION'),
      rule('CANCEL', 'CANCELLED'),
    ]);
  }
}

export class RequiresResolutionState extends OrderState {
  public constructor() {
    super('REQUIRES_RESOLUTION', [rule('RESOLVE_ISSUE', 'CONFIRMED'), rule('CANCEL', 'CANCELLED')]);
  }
}

export class PackagingState extends OrderState {
  public constructor() {
    super('PACKAGING', [
      rule('MARK_READY', 'READY'),
      rule('RAISE_ISSUE', 'REQUIRES_RESOLUTION'),
      rule('CANCEL', 'CANCELLED'),
    ]);
  }
}

export class ReadyState extends OrderState {
  public constructor() {
    super('READY', [
      rule('ASSIGN_COURIER', 'DELIVERING', { guard: requireDelivery }),
      rule('CONFIRM_PICKUP', 'COMPLETED', { guard: requirePaidPickup }),
      rule('CANCEL', 'CANCELLED'),
    ]);
  }
}

export class DeliveringState extends OrderState {
  public constructor() {
    super('DELIVERING', [
      rule('COMPLETE_DELIVERY', 'COMPLETED', { guard: requirePaid }),
      rule('CANCEL', 'CANCELLED'),
    ]);
  }
}

export class CompletedState extends OrderState {
  public constructor() {
    // Refund is a same-state business operation, not a new lifecycle transition.
    super('COMPLETED', [
      rule('INITIATE_REFUND', 'COMPLETED', { guard: requirePaid, paymentStatus: 'REFUNDED' }),
    ]);
  }
}

export class RejectedState extends OrderState {
  public constructor() {
    super('REJECTED', []);
  }
}

export class CancelledState extends OrderState {
  public constructor() {
    super('CANCELLED', []);
  }
}

const STATE_FACTORIES: Readonly<Record<OrderStatus, () => OrderState>> = Object.freeze({
  CREATED: () => new CreatedState(),
  PENDING_PAYMENT: () => new PendingPaymentState(),
  PAYMENT_FAILED: () => new PaymentFailedState(),
  PENDING_CONFIRMATION: () => new PendingConfirmationState(),
  CONFIRMED: () => new ConfirmedState(),
  COOKING: () => new CookingState(),
  QUALITY_CHECK: () => new QualityCheckState(),
  REQUIRES_RESOLUTION: () => new RequiresResolutionState(),
  PACKAGING: () => new PackagingState(),
  READY: () => new ReadyState(),
  DELIVERING: () => new DeliveringState(),
  COMPLETED: () => new CompletedState(),
  REJECTED: () => new RejectedState(),
  CANCELLED: () => new CancelledState(),
});

/** Restores a fresh polymorphic state object from its persisted string id. */
export function restoreOrderState(status: string): OrderState {
  const factory = STATE_FACTORIES[status as OrderStatus];
  if (factory === undefined) {
    throw new OrderDomainError(`Unknown order state: ${status}`, 'UNKNOWN_STATE');
  }
  return factory();
}
