import { PaymentError } from '../../payments/domain/payment.errors.js';
import type {
  IdempotencyClaim,
  IdempotencyRecordView,
  IdempotencyStore,
} from './idempotency.port.js';

interface StoredRecord {
  scope: string;
  key: string;
  requestHash: string;
  status: 'IN_PROGRESS' | 'COMPLETED';
  responseBody?: unknown;
  expiresAt: Date;
}

/**
 * ТОЛЬКО для unit-тестов. Не использовать в production:
 * состояние хранится в памяти процесса и не переживает рестарт,
 * нет распределённой атомарности. Production-реализация порта —
 * поверх таблицы `idempotency_records` (Prisma) с уникальным
 * индексом (scope, key) и INSERT ... ON CONFLICT DO NOTHING.
 */
export class InMemoryIdempotencyStore implements IdempotencyStore {
  private readonly records = new Map<string, StoredRecord>();

  acquire(
    scope: string,
    key: string,
    requestHash: string,
    expiresAt: Date,
  ): Promise<IdempotencyClaim> {
    const compoundKey = `${scope}:${key}`;
    const existing = this.records.get(compoundKey);
    if (!existing) {
      this.records.set(compoundKey, {
        scope,
        key,
        requestHash,
        status: 'IN_PROGRESS',
        expiresAt,
      });
      return Promise.resolve({ kind: 'ACQUIRED' });
    }
    if (existing.requestHash !== requestHash) {
      return Promise.resolve({ kind: 'CONFLICT', existingHash: existing.requestHash });
    }
    if (existing.status === 'COMPLETED') {
      return Promise.resolve({ kind: 'REPLAY', record: this.toView(existing) });
    }
    return Promise.resolve({ kind: 'IN_PROGRESS' });
  }

  complete(scope: string, key: string, requestHash: string, responseBody: unknown): Promise<void> {
    const existing = this.records.get(`${scope}:${key}`);
    if (!existing || existing.requestHash !== requestHash) {
      throw new PaymentError(
        'IDEMPOTENCY_CONFLICT',
        'Нельзя зафиксировать результат под чужим отпечатком запроса',
      );
    }
    existing.status = 'COMPLETED';
    existing.responseBody = responseBody;
    return Promise.resolve();
  }

  release(scope: string, key: string, requestHash: string): Promise<void> {
    const compoundKey = `${scope}:${key}`;
    const existing = this.records.get(compoundKey);
    if (existing && existing.requestHash === requestHash && existing.status === 'IN_PROGRESS') {
      this.records.delete(compoundKey);
    }
    return Promise.resolve();
  }

  find(scope: string, key: string): Promise<IdempotencyRecordView | null> {
    const existing = this.records.get(`${scope}:${key}`);
    return Promise.resolve(existing ? this.toView(existing) : null);
  }

  private toView(record: StoredRecord): IdempotencyRecordView {
    return {
      scope: record.scope,
      key: record.key,
      requestHash: record.requestHash,
      status: record.status,
      ...(record.responseBody !== undefined ? { responseBody: record.responseBody } : {}),
      expiresAt: record.expiresAt,
    };
  }
}
