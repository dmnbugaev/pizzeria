import { DomainError } from '../../../common/domain-error.js';
import type { FulfillmentContext, FulfillmentEstimator, FulfillmentValidator, HandoffHandler } from './fulfillment.types.js';
import type { OrderFulfillmentProcess } from './order-fulfillment.process.js';
import { DeliveryFulfillmentProcess, PickupFulfillmentProcess } from './order-fulfillment.process.js';
import type { FulfillmentCompletionPort } from './fulfillment.types.js';

export abstract class FulfillmentFactory {
  abstract createValidator(): FulfillmentValidator;
  abstract createEstimator(): FulfillmentEstimator;
  abstract createHandoffHandler(): HandoffHandler;
  abstract createProcess(completion: FulfillmentCompletionPort): OrderFulfillmentProcess;
}

abstract class BaseValidator implements FulfillmentValidator {
  constructor(private readonly method: 'PICKUP' | 'DELIVERY') {}
  validate(context: FulfillmentContext): void {
    if (context.fulfillmentMethod !== this.method) {
      throw new DomainError('INVALID_ORDER_TRANSITION', 'Компоненты способа получения несовместимы.');
    }
  }
}

class PickupValidator extends BaseValidator {
  constructor() { super('PICKUP'); }
}
class DeliveryValidator extends BaseValidator {
  constructor() { super('DELIVERY'); }
}

class PickupHandoffHandler implements HandoffHandler {
  async handoff(context: FulfillmentContext): Promise<void> {
    if (context.orderStatus !== 'READY') throw new DomainError('INVALID_ORDER_TRANSITION');
  }
}
class DeliveryHandoffHandler implements HandoffHandler {
  async handoff(context: FulfillmentContext): Promise<void> {
    if (context.orderStatus !== 'DELIVERING') throw new DomainError('INVALID_ORDER_TRANSITION');
  }
}

export class PickupOrderFactory extends FulfillmentFactory {
  constructor(private readonly estimator: FulfillmentEstimator) { super(); }
  createValidator(): FulfillmentValidator { return new PickupValidator(); }
  createEstimator(): FulfillmentEstimator { return this.estimator; }
  createHandoffHandler(): HandoffHandler { return new PickupHandoffHandler(); }
  createProcess(completion: FulfillmentCompletionPort): OrderFulfillmentProcess {
    return new PickupFulfillmentProcess(this.createValidator(), this.createHandoffHandler(), completion);
  }
}

export class DeliveryOrderFactory extends FulfillmentFactory {
  constructor(private readonly estimator: FulfillmentEstimator) { super(); }
  createValidator(): FulfillmentValidator { return new DeliveryValidator(); }
  createEstimator(): FulfillmentEstimator { return this.estimator; }
  createHandoffHandler(): HandoffHandler { return new DeliveryHandoffHandler(); }
  createProcess(completion: FulfillmentCompletionPort): OrderFulfillmentProcess {
    return new DeliveryFulfillmentProcess(this.createValidator(), this.createHandoffHandler(), completion);
  }
}
