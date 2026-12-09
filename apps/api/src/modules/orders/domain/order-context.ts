import { restoreOrderState, type OrderState } from './order-state.js';
import {
  ORDER_ACTION_DEFINITIONS,
  OrderDomainError,
  type FulfillmentType,
  type OrderAction,
  type OrderActionInput,
  type OrderStatus,
  type OrderTransition,
  type PaymentStatus,
} from './order-types.js';

export interface OrderContextSnapshot {
  readonly orderId: string;
  readonly status: OrderStatus;
  readonly paymentStatus: PaymentStatus;
  readonly fulfillmentType: FulfillmentType;
  readonly version: number;
}

/** Restorable State context. Persistence and transactions belong to the command handler. */
export class OrderContext {
  private currentState: OrderState;
  private currentPaymentStatus: PaymentStatus;
  private currentVersion: number;

  public constructor(private readonly snapshot: OrderContextSnapshot) {
    if (snapshot.orderId.trim().length === 0) {
      throw new Error('orderId must not be empty');
    }
    if (!Number.isSafeInteger(snapshot.version) || snapshot.version < 0) {
      throw new RangeError('version must be a non-negative safe integer');
    }
    this.currentState = restoreOrderState(snapshot.status);
    this.currentPaymentStatus = snapshot.paymentStatus;
    this.currentVersion = snapshot.version;
  }

  public static create(orderId: string, fulfillmentType: FulfillmentType): OrderContext {
    return new OrderContext({
      orderId,
      fulfillmentType,
      status: 'CREATED',
      paymentStatus: 'UNPAID',
      version: 0,
    });
  }

  public static restore(snapshot: OrderContextSnapshot): OrderContext {
    return new OrderContext(snapshot);
  }

  public get orderId(): string {
    return this.snapshot.orderId;
  }

  public get status(): OrderStatus {
    return this.currentState.status;
  }

  public get state(): OrderState {
    return this.currentState;
  }

  public get paymentStatus(): PaymentStatus {
    return this.currentPaymentStatus;
  }

  public get fulfillmentType(): FulfillmentType {
    return this.snapshot.fulfillmentType;
  }

  public get version(): number {
    return this.currentVersion;
  }

  public execute(action: OrderAction, input: OrderActionInput): OrderTransition {
    const actionDefinition = ORDER_ACTION_DEFINITIONS[action];
    this.authorize(input, action);
    const reason = this.validateReason(action, input.reason);
    const from = this.status;
    const decision = this.currentState.handle(action, this);

    this.currentState = restoreOrderState(decision.to);
    if (decision.paymentStatus !== undefined) {
      this.currentPaymentStatus = decision.paymentStatus;
    }
    this.currentVersion += 1;

    return Object.freeze({
      orderId: this.orderId,
      from,
      to: decision.to,
      action,
      bpmnEventId: actionDefinition.bpmnEventId,
      actorId: input.actor.id,
      ...(reason !== undefined ? { reason } : {}),
      metadata: Object.freeze({ ...(input.metadata ?? {}) }),
      version: this.currentVersion,
    });
  }

  private authorize(input: OrderActionInput, action: OrderAction): void {
    if (input.actor.id.trim().length === 0) {
      throw new OrderDomainError('Actor id must not be empty', 'ACTION_FORBIDDEN');
    }
    const allowedRoles = ORDER_ACTION_DEFINITIONS[action].allowedRoles;
    if (!input.actor.roles.some((role) => allowedRoles.includes(role))) {
      throw new OrderDomainError(
        `Actor is not authorized for action ${action}`,
        'ACTION_FORBIDDEN',
      );
    }
  }

  private validateReason(action: OrderAction, reason: string | undefined): string | undefined {
    const normalized = reason?.trim();
    if (ORDER_ACTION_DEFINITIONS[action].requiresReason && normalized === undefined) {
      throw new OrderDomainError(`Action ${action} requires a reason`, 'INVALID_ACTION_METADATA');
    }
    if (ORDER_ACTION_DEFINITIONS[action].requiresReason && normalized === '') {
      throw new OrderDomainError(`Action ${action} requires a reason`, 'INVALID_ACTION_METADATA');
    }
    return normalized;
  }
}
