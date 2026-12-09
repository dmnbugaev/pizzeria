import type { PaymentErrorCode } from './payment.errors.js';

/**
 * Доменный контракт платёжного шлюза (порт).
 *
 * Контракт выражен в терминах домена Anime Pizza: суммы в копейках
 * (целые minor units), статусы и ссылки на транзакции — доменные.
 * Конкретные провайдеры подключаются через адаптеры, которые переводят
 * этот контракт в протокол провайдера и обратно.
 */

export type GatewayPaymentStatus =
  | 'PENDING'
  | 'PROCESSING'
  | 'SUCCEEDED'
  | 'FAILED'
  | 'CANCELLED';

export type GatewayRefundStatus = 'PENDING' | 'SUCCEEDED' | 'FAILED';

/** Доменные коды отказа платежа, нормализованные адаптером из ошибок провайдера. */
export type PaymentFailureCode =
  | 'INSUFFICIENT_FUNDS'
  | 'CARD_DECLINED'
  | 'FRAUD_SUSPECTED'
  | 'PROVIDER_UNAVAILABLE'
  | 'UNKNOWN';

export interface CreatePaymentRequest {
  /** Внутренний идентификатор платежа (UUID из БД). */
  readonly paymentId: string;
  readonly orderId: string;
  /** Сумма в копейках, неотрицательное целое. */
  readonly amountMinor: number;
  readonly currency: 'RUB';
  readonly description: string;
  readonly idempotencyKey: string;
  /** Управляемый отказ для изолированной демонстрации; адаптер сам переводит его провайдеру. */
  readonly simulateFailure?: boolean;
  readonly customerEmail?: string;
  readonly returnUrl?: string;
}

export interface GatewayPayment {
  /**
   * Доменная ссылка на транзакцию. Адаптер отображает сюда
   * провайдер-специфичный идентификатор (например, invoice reference).
   */
  readonly transactionRef: string;
  /** Идентификатор операции списания у провайдера, если уже создана. */
  readonly operationId?: string;
  readonly status: GatewayPaymentStatus;
  readonly confirmationUrl?: string;
  readonly clientRef?: string;
  readonly amountMinor?: number;
  readonly failureCode?: PaymentFailureCode;
  /** Человекочитаемое описание отказа на русском языке. */
  readonly failureMessage?: string;
}

export interface RefundPaymentRequest {
  /** Доменная ссылка на транзакцию, по которой выполняется возврат. */
  readonly transactionRef: string;
  /** Сумма возврата в копейках (может быть частичной). */
  readonly amountMinor: number;
  readonly reason: string;
  readonly idempotencyKey: string;
}

/**
 * Запрос на проверку состояния платежа.
 *
 * Помимо ссылки на транзакцию несёт ОЖИДАЕМЫЕ реквизиты платежа:
 * адаптер обязан сверить ответ провайдера с ними (ссылка на инвойс,
 * clientRef, сумма, валюта). Расхождение означает подмену или повреждение
 * состояния у провайдера и должно отклоняться retryable-ошибкой — это не
 * отказ платежа и тем более не подтверждение оплаты.
 */
export interface VerifyPaymentRequest {
  /** Доменная ссылка на транзакцию, полученная при createPayment. */
  readonly transactionRef: string;
  /** Ожидаемый внутренний идентификатор платежа (clientRef у провайдера). */
  readonly paymentId: string;
  /** Ожидаемая сумма в копейках. */
  readonly amountMinor: number;
  /** Ожидаемая валюта. */
  readonly currency: 'RUB';
}

export interface GatewayRefund {
  /** Доменная ссылка на операцию возврата. */
  readonly refundRef: string;
  readonly status: GatewayRefundStatus;
  readonly failureCode?: PaymentErrorCode;
  readonly failureMessage?: string;
}

/**
 * Порт платёжного шлюза: создание, проверка состояния и возврат.
 * Реализации обязаны быть идемпотентными по idempotencyKey.
 */
export interface PaymentGateway {
  readonly providerName: string;
  createPayment(request: CreatePaymentRequest): Promise<GatewayPayment>;
  verifyPayment(request: VerifyPaymentRequest): Promise<GatewayPayment>;
  refundPayment(request: RefundPaymentRequest): Promise<GatewayRefund>;
}
