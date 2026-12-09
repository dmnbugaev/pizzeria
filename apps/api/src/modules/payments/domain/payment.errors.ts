/**
 * Доменные ошибки платёжного модуля Anime Pizza.
 * Сообщения — на русском языке, коды — стабильные строки для API-слоя.
 */
export type PaymentErrorCode =
  | 'INVALID_PAYMENT_AMOUNT'
  | 'INVALID_PAYMENT_COMMAND'
  | 'PAYMENT_DECLINED'
  | 'PAYMENT_PROVIDER_UNAVAILABLE'
  | 'PAYMENT_NOT_FOUND'
  | 'PAYMENT_ALREADY_COMPLETED'
  | 'REFUND_NOT_ALLOWED'
  | 'REFUND_EXCEEDS_CAPTURED'
  | 'UNSUPPORTED_PAYMENT_METHOD'
  | 'IDEMPOTENCY_CONFLICT'
  | 'IDEMPOTENCY_IN_PROGRESS';

export class PaymentError extends Error {
  readonly code: PaymentErrorCode;
  /** Признак временной ошибки: операцию допустимо повторить с тем же ключом идемпотентности. */
  readonly retryable: boolean;

  constructor(code: PaymentErrorCode, message: string, options?: { retryable?: boolean }) {
    super(message);
    this.name = 'PaymentError';
    this.code = code;
    this.retryable = options?.retryable ?? false;
  }
}

export class PaymentDeclinedError extends PaymentError {
  constructor(message: string) {
    super('PAYMENT_DECLINED', message);
    this.name = 'PaymentDeclinedError';
  }
}

export class PaymentProviderUnavailableError extends PaymentError {
  constructor(message: string) {
    super('PAYMENT_PROVIDER_UNAVAILABLE', message, { retryable: true });
    this.name = 'PaymentProviderUnavailableError';
  }
}
