import type { FulfillmentMethod, PaymentStatus } from '@anime-pizza/contracts';

export interface FulfillmentContext {
  readonly orderId: string;
  readonly fulfillmentMethod: FulfillmentMethod;
  readonly orderStatus: string;
  readonly paymentStatus: PaymentStatus;
  readonly expectedVersion: number;
  readonly actorId: string;
}

export interface FulfillmentStepResult {
  readonly orderId: string;
  readonly phase: FulfillmentPhase;
  readonly nextPhase: FulfillmentPhase | null;
  readonly expectedVersion: number;
}

export type FulfillmentPhase = 'VALIDATE' | 'PAYMENT' | 'HANDOFF' | 'COMPLETE' | 'FINISHED';

export interface FulfillmentValidator {
  validate(context: FulfillmentContext): void;
}

export interface HandoffHandler {
  handoff(context: FulfillmentContext): Promise<void>;
}

export interface FulfillmentCompletionPort {
  markCompleted(context: FulfillmentContext): Promise<void>;
  notifyCustomer(context: FulfillmentContext): Promise<void>;
}

export interface FulfillmentEstimator {
  readonly strategyKey: string;
  estimateMinutes(context: FulfillmentContext): number;
}
