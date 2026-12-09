import { assertMinorUnits } from '@anime-pizza/shared';
import { PaymentError } from '../domain/payment.errors.js';
import type {
  PaymentContext,
  PaymentHandler,
  PaymentInitializationCommand,
  PaymentInitiationOutcome,
} from './payment-handler.js';

export interface PaymentInitializationResult {
  readonly handler: PaymentHandler;
  readonly outcome: PaymentInitiationOutcome;
}

/**
 * Абстрактный создатель платежа (паттерн «Фабричный метод»).
 *
 * Общий сценарий инициализации зафиксирован в `initialize`:
 *   1. валидация команды (общая для всех способов оплаты);
 *   2. создание специфичного обработчика через фабричный метод
 *      `createPaymentHandler()` — реализуется подклассами;
 *   3. prepare → execute обработчика;
 *   4. хук `onInitialized` для постобработки.
 *
 * Подклассы не переопределяют сам сценарий, только создают свой продукт.
 */
export abstract class PaymentCreator {
  /** Фабричный метод: какой обработчик создать — решает подкласс. */
  protected abstract createPaymentHandler(): PaymentHandler;

  async initialize(command: PaymentInitializationCommand): Promise<PaymentInitializationResult> {
    const context = this.validateCommand(command);
    const handler = this.createPaymentHandler();
    await handler.prepare(context);
    const outcome = await handler.execute(context);
    await this.onInitialized(context, outcome);
    return { handler, outcome };
  }

  /** Общая валидация команды для всех способов оплаты. */
  protected validateCommand(command: PaymentInitializationCommand): PaymentContext {
    try {
      assertMinorUnits(command.amountMinor, 'amountMinor');
    } catch {
      throw new PaymentError(
        'INVALID_PAYMENT_AMOUNT',
        'Сумма платежа должна быть неотрицательным целым числом копеек',
      );
    }
    if (command.amountMinor === 0) {
      throw new PaymentError('INVALID_PAYMENT_AMOUNT', 'Сумма платежа должна быть больше нуля');
    }
    if (command.currency !== 'RUB') {
      throw new PaymentError('INVALID_PAYMENT_COMMAND', 'Поддерживается только валюта RUB');
    }
    if (!command.paymentId.trim() || !command.orderId.trim()) {
      throw new PaymentError(
        'INVALID_PAYMENT_COMMAND',
        'Платёж должен быть привязан к платежу и заказу',
      );
    }
    if (!command.idempotencyKey.trim()) {
      throw new PaymentError(
        'INVALID_PAYMENT_COMMAND',
        'Ключ идемпотентности обязателен для платёжных операций',
      );
    }
    return {
      command,
      amountMinor: command.amountMinor,
      currency: command.currency,
    };
  }

  /** Хук постобработки; по умолчанию ничего не делает. */
  protected onInitialized(
    _context: PaymentContext,
    _outcome: PaymentInitiationOutcome,
  ): Promise<void> {
    return Promise.resolve();
  }
}
