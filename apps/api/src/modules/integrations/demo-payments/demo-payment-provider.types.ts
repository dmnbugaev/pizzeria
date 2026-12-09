/**
 * Контракт демонстрационного платёжного провайдера «DemoPay».
 *
 * НАМЕРЕННО несовместим с доменным контрактом PaymentGateway:
 *  - суммы — строки в основных единицах валюты с двумя знаками ("1990.00"),
 *    а не целые копейки;
 *  - идентификация платежа — через invoice reference ("INV-000001"),
 *    операции списания — "txn_...", возвраты — "rvsl_...";
 *  - собственная номенклатура статусов (ISSUED/CAPTURED/DECLINED/...)
 *    и кодов ошибок (INSUFFICIENT_FUNDS/ACQUIRER_DOWN/...);
 *  - имена операций: issueInvoice / getInvoiceState / reverseInvoice.
 *
 * Перевод в доменный контракт выполняет DemoPaymentGatewayAdapter.
 */

export type DemoInvoiceStatus =
  | 'ISSUED'
  | 'CAPTURED'
  | 'DECLINED'
  | 'VOID'
  | 'PARTIALLY_REVERSED'
  | 'REVERSED';

export type DemoProviderErrorCode =
  | 'MALFORMED_REQUEST'
  | 'CARD_DECLINED'
  | 'INSUFFICIENT_FUNDS'
  | 'FRAUD_SUSPECTED'
  | 'ACQUIRER_DOWN'
  | 'INVOICE_NOT_FOUND'
  | 'INVALID_INVOICE_STATE'
  | 'REFUND_LIMIT_EXCEEDED'
  | 'IDEMPOTENCY_MISMATCH';

export class DemoProviderError extends Error {
  readonly code: DemoProviderErrorCode;
  /** Временная ошибка: провайдер рекомендует повторить запрос позже. */
  readonly retryable: boolean;

  constructor(code: DemoProviderErrorCode, message: string, options?: { retryable?: boolean }) {
    super(message);
    this.name = 'DemoProviderError';
    this.code = code;
    this.retryable = options?.retryable ?? false;
  }
}

export interface DemoIssueInvoiceCommand {
  /** Внешняя ссылка клиента на свой платёж (для сверки и сценариев отказов). */
  readonly clientRef: string;
  /** Сумма строкой в основных единицах: "1990.00". */
  readonly amount: string;
  readonly currency: string;
  readonly description: string;
  readonly idempotencyKey: string;
  readonly customerEmail?: string;
}

/** Опции одного вызова issueInvoice (не часть контракта команды). */
export interface DemoIssueInvoiceOptions {
  /**
   * ТОЛЬКО для управляемых тестов: принудительный отказ при создании
   * НОВОГО инвойса. На идемпотентный replay по idempotencyKey не влияет —
   * возвращается ранее сохранённый инвойс.
   */
  readonly forceDeclineCode?: DemoProviderErrorCode;
}

export interface DemoInvoice {
  readonly invoiceReference: string;
  /** Эхо внешней ссылки клиента из команды (для сверки идемпотентного replay). */
  readonly clientRef: string;
  readonly status: DemoInvoiceStatus;
  readonly amount: string;
  readonly currency: string;
  /** Идентификатор транзакции списания; отсутствует, пока списания не было. */
  readonly lastTransactionId?: string;
  readonly declineCode?: DemoProviderErrorCode;
  readonly declineMessage?: string;
  /** Фактически списано ("1990.00"). */
  readonly capturedTotal: string;
  /** Фактически возвращено ("0.00"). */
  readonly reversedTotal: string;
}

export interface DemoReversal {
  readonly reversalId: string;
  readonly invoiceReference: string;
  readonly amount: string;
  readonly status: 'COMPLETED';
}

/** Детерминированные сценарии отказов для управляемого тестирования (без random). */
export interface DemoPaymentProviderScenarios {
  /**
   * Явные отказы по внешней ссылке клиента (clientRef → код ошибки).
   * Имеют приоритет над правилами по суффиксу суммы.
   */
  readonly declineByClientRef?: Readonly<Record<string, DemoProviderErrorCode>>;
}
