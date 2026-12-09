import type { PaymentMethod } from '@anime-pizza/contracts';
import type { PaymentFailureCode } from '../domain/payment-gateway.port.js';

/**
 * Контракт обработчика платежа (продукт паттерна «Фабричный метод»).
 * Каждый способ оплаты имеет собственный обработчик со своим сценарием.
 */

export type PaymentMethodKind = PaymentMethod; // 'ONLINE' | 'ON_RECEIPT'

export interface PaymentInitializationCommand {
  readonly paymentId: string;
  readonly orderId: string;
  readonly amountMinor: number;
  readonly currency: 'RUB';
  readonly description: string;
  readonly idempotencyKey: string;
  readonly simulateFailure?: boolean;
  readonly customerEmail?: string;
  readonly returnUrl?: string;
}

/** Провалидированный контекст, который создатель передаёт обработчику. */
export interface PaymentContext {
  readonly command: PaymentInitializationCommand;
  readonly amountMinor: number;
  readonly currency: 'RUB';
}

export type PaymentInitiationStatus =
  | 'PENDING'
  | 'PROCESSING'
  | 'SUCCEEDED'
  | 'FAILED'
  | 'DEFERRED';

export interface PaymentInitiationOutcome {
  readonly method: PaymentMethodKind;
  readonly status: PaymentInitiationStatus;
  readonly transactionRef?: string;
  readonly confirmationUrl?: string;
  readonly failureCode?: PaymentFailureCode;
  /** Человекочитаемое описание результата на русском языке. */
  readonly message: string;
}

export interface PaymentHandler {
  readonly method: PaymentMethodKind;
  /** Подготовительный этап: проверки, специфичные для способа оплаты. */
  prepare(context: PaymentContext): Promise<void>;
  /** Основной сценарий оплаты. */
  execute(context: PaymentContext): Promise<PaymentInitiationOutcome>;
}
