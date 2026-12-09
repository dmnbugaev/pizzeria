import { DomainError } from '../../../common/domain-error.js';
import type {
  FulfillmentCompletionPort,
  FulfillmentContext,
  FulfillmentPhase,
  FulfillmentStepResult,
  FulfillmentValidator,
  HandoffHandler,
} from './fulfillment.types.js';

export abstract class OrderFulfillmentProcess {
  protected constructor(
    protected readonly validator: FulfillmentValidator,
    protected readonly handoffHandler: HandoffHandler,
    protected readonly completion: FulfillmentCompletionPort,
  ) {}

  async advance(
    phase: Exclude<FulfillmentPhase, 'FINISHED'>,
    context: FulfillmentContext,
  ): Promise<FulfillmentStepResult> {
    this.validator.validate(context);
    let nextPhase: FulfillmentPhase;
    switch (phase) {
      case 'VALIDATE':
        await this.prepareForHandoff(context);
        nextPhase = 'PAYMENT';
        break;
      case 'PAYMENT':
        this.verifyPayment(context);
        nextPhase = 'HANDOFF';
        break;
      case 'HANDOFF':
        this.verifyPayment(context);
        await this.fulfill(context);
        nextPhase = 'COMPLETE';
        break;
      case 'COMPLETE':
        this.verifyPayment(context);
        await this.completion.markCompleted(context);
        await this.completion.notifyCustomer(context);
        nextPhase = 'FINISHED';
        break;
    }
    return { orderId: context.orderId, phase, nextPhase, expectedVersion: context.expectedVersion };
  }

  protected async prepareForHandoff(context: FulfillmentContext): Promise<void> {
    if (context.orderStatus !== 'READY' && context.orderStatus !== 'DELIVERING') {
      throw new DomainError('INVALID_ORDER_TRANSITION');
    }
  }

  protected verifyPayment(context: FulfillmentContext): void {
    if (context.paymentStatus !== 'PAID') {
      throw new DomainError('INVALID_ORDER_TRANSITION', 'Заказ нельзя завершить до успешной оплаты.');
    }
  }

  protected async fulfill(context: FulfillmentContext): Promise<void> {
    await this.handoffHandler.handoff(context);
  }
}

export class PickupFulfillmentProcess extends OrderFulfillmentProcess {
  public constructor(validator: FulfillmentValidator, handoffHandler: HandoffHandler, completion: FulfillmentCompletionPort) {
    super(validator, handoffHandler, completion);
  }
  protected override async prepareForHandoff(context: FulfillmentContext): Promise<void> {
    if (context.fulfillmentMethod !== 'PICKUP' || context.orderStatus !== 'READY') {
      throw new DomainError('INVALID_ORDER_TRANSITION');
    }
  }
}

export class DeliveryFulfillmentProcess extends OrderFulfillmentProcess {
  public constructor(validator: FulfillmentValidator, handoffHandler: HandoffHandler, completion: FulfillmentCompletionPort) {
    super(validator, handoffHandler, completion);
  }
  protected override async prepareForHandoff(context: FulfillmentContext): Promise<void> {
    if (context.fulfillmentMethod !== 'DELIVERY' || context.orderStatus !== 'DELIVERING') {
      throw new DomainError('INVALID_ORDER_TRANSITION');
    }
  }
}
