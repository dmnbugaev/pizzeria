import { createHash } from 'node:crypto';

/**
 * Порт хранилища идемпотентности. Production-реализация — поверх БД
 * (модель Prisma `IdempotencyRecord` с уникальным индексом (scope, key)):
 * `acquire` — атомарный INSERT ... ON CONFLICT DO NOTHING,
 * `complete` — UPDATE с проверкой requestHash.
 */

export type IdempotencyRecordStatus = 'IN_PROGRESS' | 'COMPLETED';

export interface IdempotencyRecordView {
  readonly scope: string;
  readonly key: string;
  readonly requestHash: string;
  readonly status: IdempotencyRecordStatus;
  readonly responseBody?: unknown;
  readonly expiresAt: Date;
}

export type IdempotencyClaim =
  | { readonly kind: 'ACQUIRED' }
  | { readonly kind: 'REPLAY'; readonly record: IdempotencyRecordView }
  | { readonly kind: 'CONFLICT'; readonly existingHash: string }
  | { readonly kind: 'IN_PROGRESS' };

export interface IdempotencyStore {
  /**
   * Атомарно занять ключ. Семантика:
   *  - ключа нет → создать запись IN_PROGRESS, вернуть ACQUIRED;
   *  - ключ есть, hash совпадает, COMPLETED → REPLAY с сохранённым ответом;
   *  - ключ есть, hash совпадает, IN_PROGRESS → IN_PROGRESS (параллельный запрос);
   *  - ключ есть, hash отличается → CONFLICT.
   */
  acquire(
    scope: string,
    key: string,
    requestHash: string,
    expiresAt: Date,
  ): Promise<IdempotencyClaim>;
  /** Зафиксировать результат; допустимо только для записи с совпадающим hash. */
  complete(scope: string, key: string, requestHash: string, responseBody: unknown): Promise<void>;
  /** Освободить ключ после неуспешной операции, чтобы разрешить повтор. */
  release(scope: string, key: string, requestHash: string): Promise<void>;
  find(scope: string, key: string): Promise<IdempotencyRecordView | null>;
}

/** Каноническая JSON-сериализация: ключи объектов сортируются рекурсивно. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(sortValue(value));
}

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortValue);
  }
  if (value !== null && typeof value === 'object') {
    const source = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(source).sort()) {
      const item = source[key];
      if (item !== undefined) {
        sorted[key] = sortValue(item);
      }
    }
    return sorted;
  }
  return value;
}

/** Стабильный отпечаток запроса: sha256 от канонического JSON. */
export function fingerprintOf(payload: unknown): string {
  return createHash('sha256').update(canonicalJson(payload), 'utf8').digest('hex');
}
