/**
 * Порт хранилища outbox-событий для realtime-процессора.
 * Production-реализация — PrismaOutboxStore (infrastructure/outbox).
 *
 * Модель конкурентного доступа без изменения схемы:
 * claim = атомарный перенос availableAt в будущее (lease) + attempts+1
 * через UPDATE ... WHERE status='PENDING' AND availableAt<=now.
 * Параллельные workers не дублируют обработку: lease получает один.
 * Сбой воркера → lease истекает → событие снова доступно (recovery-friendly).
 */

export interface OutboxRecordView {
  readonly id: string;
  readonly aggregateType: string;
  readonly aggregateId: string;
  readonly eventType: string;
  readonly payload: unknown;
  /** Число попыток ПОСЛЕ текущего claim (т.е. номер текущей попытки). */
  readonly attempts: number;
  readonly createdAt: Date;
}

export interface OrderRoutingView {
  readonly orderId: string;
  readonly orderNumber: string;
  readonly customerId: string;
  readonly courierId: string | null;
  readonly totalMinor: number;
  readonly status: string;
}

export interface OutboxStorePort {
  /**
   * Атомарно занять пачку PENDING-событий lease'ом до leaseUntil.
   * Возвращает только реально захваченные записи.
   */
  claimPendingBatch(input: {
    now: Date;
    leaseUntil: Date;
    limit: number;
  }): Promise<OutboxRecordView[]>;
  /**
   * Отметить событие опубликованным. Возвращает false, если событие
   * уже обработано другим воркером (lease истёк и событие ушло дальше).
   */
  markPublished(id: string, publishedAt: Date): Promise<boolean>;
  /**
   * Запланировать повтор: lastError + availableAt (экспоненциальная пауза
   * вычисляется процессором). Статус остаётся PENDING.
   */
  rescheduleForRetry(id: string, errorMessage: string, availableAt: Date): Promise<void>;
  /** Маршрутизационные данные заказа для доменных событий и SSE-фильтрации. */
  loadOrderRouting(aggregateType: string, aggregateId: string): Promise<OrderRoutingView | null>;
}
