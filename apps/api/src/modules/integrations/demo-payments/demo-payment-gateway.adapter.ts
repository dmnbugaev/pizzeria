import { assertMinorUnits } from '@anime-pizza/shared';
import { PaymentError, PaymentProviderUnavailableError } from '../../payments/domain/payment.errors.js';
import type {
  CreatePaymentRequest,
  GatewayPayment,
  GatewayRefund,
  PaymentFailureCode,
  PaymentGateway,
  RefundPaymentRequest,
  VerifyPaymentRequest,
} from '../../payments/domain/payment-gateway.port.js';
import { DemoPaymentProvider } from './demo-payment-provider.js';
import {
  DemoProviderError,
  type DemoInvoice,
  type DemoInvoiceStatus,
  type DemoProviderErrorCode,
} from './demo-payment-provider.types.js';

/** Копейки → строка major units для провайдера: 199050 → "1990.50". */
export function minorUnitsToProviderAmount(amountMinor: number): string {
  assertMinorUnits(amountMinor, 'amountMinor');
  return `${Math.floor(amountMinor / 100)}.${String(amountMinor % 100).padStart(2, '0')}`;
}

/** Разбор строки major units провайдера обратно в копейки (для сверки ответа). */
function providerAmountToMinorUnits(amount: string): number | null {
  const match = /^(\d+)\.(\d{2})$/.exec(amount);
  if (!match || match[1] === undefined || match[2] === undefined) return null;
  const value = Number(match[1]) * 100 + Number(match[2]);
  return Number.isSafeInteger(value) ? value : null;
}

const STATUS_MAP: Readonly<Record<DemoInvoiceStatus, GatewayPayment['status']>> = {
  ISSUED: 'PENDING',
  CAPTURED: 'SUCCEEDED',
  DECLINED: 'FAILED',
  VOID: 'CANCELLED',
  PARTIALLY_REVERSED: 'SUCCEEDED',
  REVERSED: 'CANCELLED',
};

const FAILURE_MAP: Readonly<Record<string, PaymentFailureCode>> = {
  INSUFFICIENT_FUNDS: 'INSUFFICIENT_FUNDS',
  CARD_DECLINED: 'CARD_DECLINED',
  FRAUD_SUSPECTED: 'FRAUD_SUSPECTED',
  ACQUIRER_DOWN: 'PROVIDER_UNAVAILABLE',
};

const FAILURE_MESSAGES_RU: Readonly<Record<PaymentFailureCode, string>> = {
  INSUFFICIENT_FUNDS: 'Недостаточно средств на карте.',
  CARD_DECLINED: 'Банк отклонил операцию. Попробуйте другую карту.',
  FRAUD_SUSPECTED: 'Операция отклонена системой безопасности банка.',
  PROVIDER_UNAVAILABLE: 'Платёжный сервис временно недоступен. Повторите попытку позже.',
  UNKNOWN: 'Оплата не прошла. Повторите попытку или выберите другой способ.',
};

/**
 * Адаптер (паттерн «Адаптер») между доменным портом PaymentGateway
 * и несовместимым контрактом демо-провайдера DemoPay.
 *
 * Переводит:
 *  - запросы: minor units → строки major units, paymentId → clientRef;
 *  - ответы: invoiceReference → transactionRef, txn_... → operationId;
 *  - статусы: ISSUED/CAPTURED/DECLINED/... → PENDING/SUCCEEDED/FAILED/...;
 *  - ошибки: коды провайдера → доменные коды и русские сообщения;
 *  - возвраты: reverseInvoice → refundPayment, rvsl_... → refundRef.
 *
 * Каждый ответ createPayment сверяется с запросом (clientRef, сумма, валюта):
 * идемпотентный replay обязан вернуть инвойс с теми же реквизитами.
 * verifyPayment дополнительно сверяет сам invoice reference с запрошенной
 * ссылкой — подмена ответа провайдера отклоняется retryable-ошибкой.
 */
export class DemoPaymentGatewayAdapter implements PaymentGateway {
  readonly providerName = 'demo-pay';

  constructor(private readonly provider: DemoPaymentProvider) {}

  async createPayment(request: CreatePaymentRequest): Promise<GatewayPayment> {
    let invoice: DemoInvoice;
    try {
      invoice = this.provider.issueInvoice(
        {
          clientRef: request.paymentId,
          amount: minorUnitsToProviderAmount(request.amountMinor),
          currency: request.currency,
          description: request.description,
          idempotencyKey: request.idempotencyKey,
          ...(request.customerEmail !== undefined ? { customerEmail: request.customerEmail } : {}),
        },
        request.simulateFailure ? { forceDeclineCode: 'CARD_DECLINED' } : {},
      );
    } catch (error) {
      throw this.translateError(error);
    }
    this.assertInvoiceMatchesRequest(invoice, request);
    return this.toGatewayPayment(invoice);
  }

  async verifyPayment(request: VerifyPaymentRequest): Promise<GatewayPayment> {
    let invoice: DemoInvoice;
    try {
      invoice = this.provider.getInvoiceState(request.transactionRef);
    } catch (error) {
      throw this.translateError(error);
    }
    // Сверка при verify так же обязательна, как при create: ответ мог быть
    // подменён или состояние провайдера повреждено. Расхождение — retryable
    // ошибка, а не смена статуса платежа.
    if (invoice.invoiceReference !== request.transactionRef) {
      throw this.mismatchedInvoice();
    }
    this.assertInvoiceShape(invoice, request);
    return this.toGatewayPayment(invoice);
  }

  async refundPayment(request: RefundPaymentRequest): Promise<GatewayRefund> {
    try {
      const reversal = this.provider.reverseInvoice(
        request.transactionRef,
        minorUnitsToProviderAmount(request.amountMinor),
        request.reason,
        request.idempotencyKey,
      );
      return { refundRef: reversal.reversalId, status: 'SUCCEEDED' };
    } catch (error) {
      throw this.translateError(error);
    }
  }

  /**
   * Сверка ответа провайдера с запросом: идемпотентный replay обязан вернуть
   * инвойс с тем же clientRef, суммой и валютой. Расхождение означает
   * повреждение состояния провайдера — это не отказ платежа.
   */
  private assertInvoiceMatchesRequest(invoice: DemoInvoice, request: CreatePaymentRequest): void {
    this.assertInvoiceShape(invoice, request);
  }

  /**
   * Общая сверка реквизитов инвойса с ожидаемыми (clientRef = paymentId,
   * сумма, валюта). Используется и при create, и при verify.
   */
  private assertInvoiceShape(
    invoice: DemoInvoice,
    expected: { readonly paymentId: string; readonly amountMinor: number; readonly currency: 'RUB' },
  ): void {
    const invoiceAmountMinor = providerAmountToMinorUnits(invoice.amount);
    if (
      invoice.clientRef !== expected.paymentId ||
      invoiceAmountMinor !== expected.amountMinor ||
      invoice.currency !== expected.currency
    ) {
      throw this.mismatchedInvoice();
    }
  }

  /** Подмена/повреждение инвойса у провайдера — временная ошибка, НЕ отказ платежа. */
  private mismatchedInvoice(): PaymentError {
    return new PaymentError(
      'PAYMENT_PROVIDER_UNAVAILABLE',
      'Платёжный провайдер вернул чужой или искажённый инвойс.',
      { retryable: true },
    );
  }

  private toGatewayPayment(invoice: DemoInvoice): GatewayPayment {
    const status = STATUS_MAP[invoice.status];
    const failureCode =
      invoice.declineCode !== undefined
        ? (FAILURE_MAP[invoice.declineCode] ?? 'UNKNOWN')
        : undefined;
    const amountMinor = providerAmountToMinorUnits(invoice.amount);
    return {
      transactionRef: invoice.invoiceReference,
      clientRef: invoice.clientRef,
      ...(amountMinor !== null ? { amountMinor } : {}),
      ...(invoice.lastTransactionId !== undefined
        ? { operationId: invoice.lastTransactionId }
        : {}),
      status,
      ...(failureCode !== undefined ? { failureCode } : {}),
      ...(failureCode !== undefined
        ? { failureMessage: FAILURE_MESSAGES_RU[failureCode] }
        : {}),
    };
  }

  private translateError(error: unknown): PaymentError {
    if (!(error instanceof DemoProviderError)) {
      return new PaymentError(
        'PAYMENT_PROVIDER_UNAVAILABLE',
        'Неожиданная ошибка платёжного провайдера',
        { retryable: true },
      );
    }
    const code: DemoProviderErrorCode = error.code;
    switch (code) {
      case 'ACQUIRER_DOWN':
        return new PaymentProviderUnavailableError(
          'Платёжный сервис временно недоступен. Повторите попытку позже.',
        );
      case 'INVOICE_NOT_FOUND':
        return new PaymentError('PAYMENT_NOT_FOUND', 'Платёж не найден у провайдера.');
      case 'INVALID_INVOICE_STATE':
        return new PaymentError(
          'REFUND_NOT_ALLOWED',
          'Возврат недоступен: платёж не был успешно списан.',
        );
      case 'REFUND_LIMIT_EXCEEDED':
        return new PaymentError(
          'REFUND_EXCEEDS_CAPTURED',
          'Сумма возврата превышает списанную сумму платежа.',
        );
      case 'MALFORMED_REQUEST':
        return new PaymentError(
          'INVALID_PAYMENT_COMMAND',
          'Некорректные параметры платёжной операции.',
        );
      case 'IDEMPOTENCY_MISMATCH':
        return new PaymentError(
          'IDEMPOTENCY_CONFLICT',
          'Ключ идемпотентности уже использован провайдером для другой операции.',
        );
      default:
        return new PaymentError(
          'PAYMENT_PROVIDER_UNAVAILABLE',
          'Платёжный провайдер вернул неизвестную ошибку.',
          { retryable: error.retryable },
        );
    }
  }
}
