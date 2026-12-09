import type { OrderContext } from './order-context.js';
import type { OrderAction, OrderActionInput, OrderActor, OrderTransition } from './order-types.js';

export type OrderCommandType =
  | 'CONFIRM_ORDER'
  | 'REJECT_ORDER'
  | 'CANCEL_ORDER'
  | 'START_COOKING'
  | 'RECORD_QUALITY_CHECK'
  | 'MARK_ORDER_READY'
  | 'ASSIGN_COURIER'
  | 'CONFIRM_PICKUP'
  | 'COMPLETE_DELIVERY'
  | 'INITIATE_REFUND';

export interface OrderCommandExecutionContext {
  readonly actor: OrderActor;
  readonly expectedVersion: number;
  readonly idempotencyKey: string;
  readonly reason?: string;
  readonly metadata?: Readonly<Record<string, string>>;
}

export interface OrderCommand {
  readonly commandType: OrderCommandType;
  readonly orderId: string;
  readonly action: OrderAction;
  execute(order: OrderContext, context: OrderCommandExecutionContext): OrderTransition;
}

abstract class BaseOrderCommand implements OrderCommand {
  private readonly commandReason: string | undefined;
  private readonly commandMetadata: Readonly<Record<string, string>>;

  protected constructor(
    public readonly commandType: OrderCommandType,
    public readonly orderId: string,
    public readonly action: OrderAction,
    reason?: string,
    metadata: Readonly<Record<string, string>> = {},
  ) {
    if (orderId.trim().length === 0) {
      throw new Error('orderId must not be empty');
    }
    this.commandReason = reason;
    this.commandMetadata = Object.freeze({ ...metadata });
  }

  public execute(order: OrderContext, context: OrderCommandExecutionContext): OrderTransition {
    const reason = this.commandReason ?? context.reason;
    const input: OrderActionInput = {
      actor: context.actor,
      ...(reason !== undefined ? { reason } : {}),
      metadata: Object.freeze({ ...(context.metadata ?? {}), ...this.commandMetadata }),
    };
    return order.execute(this.action, input);
  }
}

export class ConfirmOrder extends BaseOrderCommand {
  public constructor(orderId: string) {
    super('CONFIRM_ORDER', orderId, 'CONFIRM');
  }
}

export class RejectOrder extends BaseOrderCommand {
  public constructor(orderId: string, reason: string) {
    super('REJECT_ORDER', orderId, 'REJECT', reason);
  }
}

export class CancelOrder extends BaseOrderCommand {
  public constructor(orderId: string, reason: string) {
    super('CANCEL_ORDER', orderId, 'CANCEL', reason);
  }
}

export class StartCooking extends BaseOrderCommand {
  public constructor(orderId: string) {
    super('START_COOKING', orderId, 'START_COOKING');
  }
}

export class RecordQualityCheck extends BaseOrderCommand {
  public constructor(orderId: string, passed: boolean, reason?: string) {
    super('RECORD_QUALITY_CHECK', orderId, passed ? 'QUALITY_PASSED' : 'QUALITY_FAILED', reason);
  }
}

export class MarkOrderReady extends BaseOrderCommand {
  public constructor(orderId: string) {
    super('MARK_ORDER_READY', orderId, 'MARK_READY');
  }
}

export class AssignCourier extends BaseOrderCommand {
  public constructor(orderId: string, courierId: string) {
    if (courierId.trim().length === 0) {
      throw new Error('courierId must not be empty');
    }
    super('ASSIGN_COURIER', orderId, 'ASSIGN_COURIER', undefined, { courierId });
  }
}

export class ConfirmPickup extends BaseOrderCommand {
  public constructor(orderId: string) {
    super('CONFIRM_PICKUP', orderId, 'CONFIRM_PICKUP');
  }
}

export class CompleteDelivery extends BaseOrderCommand {
  public constructor(orderId: string) {
    super('COMPLETE_DELIVERY', orderId, 'COMPLETE_DELIVERY');
  }
}

export class InitiateRefund extends BaseOrderCommand {
  public constructor(orderId: string, reason: string) {
    super('INITIATE_REFUND', orderId, 'INITIATE_REFUND', reason);
  }
}

export interface OrderCommandOutcome {
  readonly transition: OrderTransition;
}

/**
 * Persistence port: implementations load the order, check expectedVersion and
 * idempotencyKey, execute the command, and commit domain changes atomically.
 */
export interface OrderCommandHandler {
  handle(
    command: OrderCommand,
    context: OrderCommandExecutionContext,
  ): Promise<OrderCommandOutcome>;
}

export interface OrderCommandReceipt {
  readonly commandType: OrderCommandType;
  readonly orderId: string;
  readonly action: OrderAction;
  readonly from: OrderTransition['from'];
  readonly to: OrderTransition['to'];
  readonly actorId: string;
  readonly expectedVersion: number;
  readonly orderVersion: number;
  readonly idempotencyKey: string;
  readonly bpmnEventId: string;
  readonly reason?: string;
  readonly metadata: Readonly<Record<string, string>>;
}

/** Invoker: validates envelope, delegates execution, and emits a structured receipt. */
export class OrderCommandDispatcher {
  public constructor(private readonly handler: OrderCommandHandler) {}

  public async dispatch(
    command: OrderCommand,
    context: OrderCommandExecutionContext,
  ): Promise<OrderCommandReceipt> {
    if (!Number.isSafeInteger(context.expectedVersion) || context.expectedVersion < 0) {
      throw new RangeError('expectedVersion must be a non-negative safe integer');
    }
    const idempotencyKey = context.idempotencyKey.trim();
    if (idempotencyKey.length === 0) {
      throw new Error('idempotencyKey must not be empty');
    }

    const outcome = await this.handler.handle(command, { ...context, idempotencyKey });
    const transition = outcome.transition;
    if (
      transition.orderId !== command.orderId ||
      transition.action !== command.action ||
      transition.actorId !== context.actor.id
    ) {
      throw new Error('Command handler returned a mismatched transition');
    }

    return Object.freeze({
      commandType: command.commandType,
      orderId: command.orderId,
      action: command.action,
      from: transition.from,
      to: transition.to,
      actorId: transition.actorId,
      expectedVersion: context.expectedVersion,
      orderVersion: transition.version,
      idempotencyKey,
      bpmnEventId: transition.bpmnEventId,
      ...(transition.reason !== undefined ? { reason: transition.reason } : {}),
      metadata: transition.metadata,
    });
  }
}
