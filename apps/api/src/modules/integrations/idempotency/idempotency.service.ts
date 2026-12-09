import { PaymentError } from '../../payments/domain/payment.errors.js';
import { fingerprintOf, type IdempotencyStore } from './idempotency.port.js';

export interface IdempotentExecution<T> {
  readonly result: T;
  /** true — результат восстановлен из хранилища, операция повторно не выполнялась. */
  readonly replayed: boolean;
}

export interface IdempotencyServiceOptions {
  /** Время жизни записи идемпотентности, мс. По умолчанию 24 часа. */
  readonly ttlMs?: number;
  readonly now?: () => Date;
}

const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * Сервис идемпотентности с fingerprint-семантикой:
 *  - same key + same hash  → возвращается прежний результат, операция не повторяется
 *    (дубликат финансового эффекта предотвращён);
 *  - same key + different hash → IdempotencyConflictError (ключ переиспользован
 *    с другим содержимым запроса);
 *  - операция завершилась ошибкой → ключ освобождается, повтор разрешён.
 */
export class IdempotencyService {
  private readonly ttlMs: number;
  private readonly now: () => Date;

  constructor(
    private readonly store: IdempotencyStore,
    options: IdempotencyServiceOptions = {},
  ) {
    this.ttlMs = options.ttlMs ?? DEFAULT_TTL_MS;
    this.now = options.now ?? (() => new Date());
  }

  async execute<T>(
    scope: string,
    key: string,
    payload: unknown,
    operation: () => Promise<T>,
  ): Promise<IdempotentExecution<T>> {
    const hash = fingerprintOf(payload);
    const expiresAt = new Date(this.now().getTime() + this.ttlMs);
    const claim = await this.store.acquire(scope, key, hash, expiresAt);

    switch (claim.kind) {
      case 'REPLAY':
        return { result: claim.record.responseBody as T, replayed: true };
      case 'CONFLICT':
        throw new PaymentError(
          'IDEMPOTENCY_CONFLICT',
          'Ключ идемпотентности уже использован для другого запроса. Сформируйте новый ключ.',
        );
      case 'IN_PROGRESS':
        throw new PaymentError(
          'IDEMPOTENCY_IN_PROGRESS',
          'Запрос с таким ключом уже обрабатывается. Дождитесь завершения.',
          { retryable: true },
        );
      case 'ACQUIRED':
        break;
    }

    try {
      const result = await operation();
      await this.store.complete(scope, key, hash, result);
      return { result, replayed: false };
    } catch (error) {
      await this.store.release(scope, key, hash);
      throw error;
    }
  }
}
