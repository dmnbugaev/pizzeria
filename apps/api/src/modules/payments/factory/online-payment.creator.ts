import type { PaymentGateway } from '../domain/payment-gateway.port.js';
import { PaymentCreator } from './payment-creator.js';
import type {
  PaymentContext,
  PaymentHandler,
  PaymentInitiationOutcome,
} from './payment-handler.js';

/**
 * Обработчик онлайн-оплаты: обращается к платёжному шлюзу,
 * при необходимости подтверждает состояние через verifyPayment.
 */
export class OnlinePaymentHandler implements PaymentHandler {
  readonly method = 'ONLINE' as const;

  constructor(private readonly gateway: PaymentGateway) {}

  prepare(_context: PaymentContext): Promise<void> {
    // Для онлайн-оплаты дополнительной подготовки не требуется:
    // валидацию выполняет создатель, шлюз проверяет реквизиты сам.
    return Promise.resolve();
  }

  async execute(context: PaymentContext): Promise<PaymentInitiationOutcome> {
    const { command } = context;
    const created = await this.gateway.createPayment({
      paymentId: command.paymentId,
      orderId: command.orderId,
      amountMinor: context.amountMinor,
      currency: context.currency,
      description: command.description,
      idempotencyKey: command.idempotencyKey,
      ...(command.simulateFailure !== undefined ? { simulateFailure: command.simulateFailure } : {}),
      ...(command.customerEmail !== undefined ? { customerEmail: command.customerEmail } : {}),
      ...(command.returnUrl !== undefined ? { returnUrl: command.returnUrl } : {}),
    });

    if (created.status === 'FAILED') {
      return {
        method: this.method,
        status: 'FAILED',
        transactionRef: created.transactionRef,
        ...(created.failureCode !== undefined ? { failureCode: created.failureCode } : {}),
        message: created.failureMessage ?? 'Оплата отклонена платёжным провайдером',
      };
    }

    // Промежуточные состояния подтверждаем одним контрольным запросом.
    // Передаём ожидаемые реквизиты платежа: адаптер обязан сверить ответ
    // провайдера (invoice reference, clientRef, сумма, валюта) — подмена
    // или повреждение состояния отклоняется retryable-ошибкой, а не
    // трактуется как успех или отказ платежа.
    const settled =
      created.status === 'PENDING' || created.status === 'PROCESSING'
        ? await this.gateway.verifyPayment({
            transactionRef: created.transactionRef,
            paymentId: command.paymentId,
            amountMinor: context.amountMinor,
            currency: context.currency,
          })
        : created;

    const base = {
      method: this.method,
      transactionRef: settled.transactionRef,
      ...(settled.confirmationUrl !== undefined
        ? { confirmationUrl: settled.confirmationUrl }
        : {}),
    } as const;

    switch (settled.status) {
      case 'SUCCEEDED':
        return { ...base, status: 'SUCCEEDED', message: 'Оплата успешно проведена' };
      case 'CANCELLED':
      case 'FAILED':
        return {
          ...base,
          status: 'FAILED',
          ...(settled.failureCode !== undefined ? { failureCode: settled.failureCode } : {}),
          message: settled.failureMessage ?? 'Оплата не прошла. Повторите попытку позже.',
        };
      default:
        return {
          ...base,
          status: 'PENDING',
          message: 'Платёж принят в обработку платёжным провайдером',
        };
    }
  }
}

/** Создатель онлайн-оплаты (конкретный создатель фабричного метода). */
export class OnlinePaymentCreator extends PaymentCreator {
  constructor(private readonly gateway: PaymentGateway) {
    super();
  }

  protected createPaymentHandler(): PaymentHandler {
    return new OnlinePaymentHandler(this.gateway);
  }
}
