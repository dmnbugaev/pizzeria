import { PaymentError } from '../domain/payment.errors.js';
import { PaymentCreator } from './payment-creator.js';
import type {
  PaymentContext,
  PaymentHandler,
  PaymentInitiationOutcome,
} from './payment-handler.js';

/**
 * Обработчик отложенной оплаты (оплата при получении).
 * Платёжный шлюз не вызывается: заказ фиксируется в статусе DEFERRED,
 * деньги списываются при выдаче/доставке заказа.
 */
export class DeferredPaymentHandler implements PaymentHandler {
  readonly method = 'ON_RECEIPT' as const;

  constructor(private readonly maxDeferredAmountMinor: number) {}

  prepare(context: PaymentContext): Promise<void> {
    if (context.amountMinor > this.maxDeferredAmountMinor) {
      throw new PaymentError(
        'UNSUPPORTED_PAYMENT_METHOD',
        `Оплата при получении доступна для заказов до ${this.maxDeferredAmountMinor} коп. Выберите онлайн-оплату.`,
      );
    }
    return Promise.resolve();
  }

  execute(context: PaymentContext): Promise<PaymentInitiationOutcome> {
    return Promise.resolve({
      method: this.method,
      status: 'DEFERRED',
      message: `Оплата при получении заказа: к оплате ${context.amountMinor} коп.`,
    });
  }
}

/** Создатель отложенной оплаты (конкретный создатель фабричного метода). */
export class DeferredPaymentCreator extends PaymentCreator {
  constructor(private readonly maxDeferredAmountMinor = 500_000) {
    super();
  }

  protected createPaymentHandler(): PaymentHandler {
    return new DeferredPaymentHandler(this.maxDeferredAmountMinor);
  }
}
