/**
 * Порты наблюдателей доменных событий. Production-реализации — поверх БД
 * (inbox — уникальный индекс (eventId, handlerName); история — модель
 * Prisma `OrderStatusHistory`) и внешних систем аналитики.
 */

/** Идемпотентный inbox: предотвращает повторную обработку события обработчиком. */
export interface InboxPort {
  /**
   * Была ли пара (eventId, handlerName) уже успешно обработана.
   * В production-реализации атомарность достигается уникальным индексом
   * и фиксацией markProcessed в той же транзакции, что и эффект обработчика.
   */
  hasProcessed(eventId: string, handlerName: string): Promise<boolean>;
  /** Зафиксировать успешную обработку (идемпотентно). */
  markProcessed(eventId: string, handlerName: string): Promise<void>;
  /** Зафиксировать неуспешную обработку (для аудита/диагностики). */
  markFailed(eventId: string, handlerName: string, errorMessage: string): Promise<void>;
}

export interface OrderHistoryEntry {
  readonly orderId: string;
  readonly fromStatus: string | null;
  readonly toStatus: string;
  readonly changedById?: string;
  readonly reason?: string;
}

/** Критичный порт: история статусов заказа обязана быть записана. */
export interface OrderHistoryPort {
  append(entry: OrderHistoryEntry): Promise<void>;
}

export interface AnalyticsTrackCommand {
  readonly eventName: string;
  readonly orderId: string;
  readonly properties: Record<string, string | number>;
}

export interface AnalyticsPort {
  track(command: AnalyticsTrackCommand): Promise<void>;
}

export interface KitchenQueueItem {
  readonly orderId: string;
  readonly orderNumber: string;
  readonly enqueuedAt: Date;
}

export interface KitchenQueuePort {
  enqueue(item: KitchenQueueItem): Promise<void>;
}
