import type { OrderDomainEvent } from './domain-event.js';
import type { InboxPort } from './observer-ports.js';

/** Наблюдатель доменных событий (паттерн «Наблюдатель»). */
export interface DomainEventObserver {
  readonly name: string;
  /**
   * Критичные наблюдатели НЕ fire-and-forget: их сбой после исчерпания
   * повторов приводит к CriticalObserverError (событие не теряется молча).
   */
  readonly critical: boolean;
  supports(event: OrderDomainEvent): boolean;
  handle(event: OrderDomainEvent): Promise<void>;
}

export type ObserverHandleStatus = 'PROCESSED' | 'DUPLICATE' | 'FAILED';

export interface ObserverHandleResult {
  readonly observer: string;
  readonly eventId: string;
  readonly eventType: string;
  readonly status: ObserverHandleStatus;
  readonly attempts: number;
  readonly errorMessage?: string;
}

export class CriticalObserverError extends Error {
  constructor(
    readonly observerName: string,
    readonly eventId: string,
    cause: unknown,
  ) {
    super(
      `Критичный обработчик «${observerName}» не смог обработать событие ${eventId}: ${
        cause instanceof Error ? cause.message : String(cause)
      }`,
    );
    this.name = 'CriticalObserverError';
  }
}

export interface EventDispatcherOptions {
  /** Максимум попыток на обработчика (включая первую). По умолчанию 3. */
  readonly maxAttempts?: number;
  /** Пауза между повторами, мс. По умолчанию 50. */
  readonly retryDelayMs?: number;
  /** Инжектируемый sleep (в тестах — без реальных задержек). */
  readonly sleep?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Диспетчер доменных событий. События публикуются только через
 * `dispatchAfterCommit` — после успешного коммита транзакции.
 *
 * Гарантии:
 *  - идемпотентность: пара (eventId, observer) обрабатывается один раз
 *    через InboxPort; повторные публикации дают статус DUPLICATE;
 *  - повторы: временные сбои повторяются до maxAttempts с паузой;
 *  - критичные наблюдатели: сбой после повторов → CriticalObserverError;
 *  - некритичные: сбой фиксируется в результате, остальные не блокируются.
 */
export class DomainEventDispatcher {
  private readonly maxAttempts: number;
  private readonly retryDelayMs: number;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(
    private readonly observers: readonly DomainEventObserver[],
    private readonly inbox: InboxPort,
    options: EventDispatcherOptions = {},
  ) {
    this.maxAttempts = options.maxAttempts ?? 3;
    this.retryDelayMs = options.retryDelayMs ?? 50;
    this.sleep = options.sleep ?? defaultSleep;
  }

  async dispatchAfterCommit(
    events: readonly OrderDomainEvent[],
  ): Promise<ObserverHandleResult[]> {
    const results: ObserverHandleResult[] = [];
    for (const event of events) {
      for (const observer of this.observers) {
        if (!observer.supports(event)) {
          continue;
        }
        const result = await this.handleWithInbox(observer, event);
        results.push(result);
        if (result.status === 'FAILED' && observer.critical) {
          throw new CriticalObserverError(observer.name, event.eventId, result.errorMessage);
        }
      }
    }
    return results;
  }

  private async handleWithInbox(
    observer: DomainEventObserver,
    event: OrderDomainEvent,
  ): Promise<ObserverHandleResult> {
    const base = { observer: observer.name, eventId: event.eventId, eventType: event.eventType };

    const alreadyProcessed = await this.inbox.hasProcessed(event.eventId, observer.name);
    if (alreadyProcessed) {
      return { ...base, status: 'DUPLICATE', attempts: 0 };
    }

    for (let attempt = 1; attempt <= this.maxAttempts; attempt += 1) {
      try {
        await observer.handle(event);
        await this.inbox.markProcessed(event.eventId, observer.name);
        return { ...base, status: 'PROCESSED', attempts: attempt };
      } catch (error) {
        if (attempt === this.maxAttempts) {
          const errorMessage = error instanceof Error ? error.message : String(error);
          await this.inbox.markFailed(event.eventId, observer.name, errorMessage);
          return { ...base, status: 'FAILED', attempts: attempt, errorMessage };
        }
        await this.sleep(this.retryDelayMs);
      }
    }

    // Недостижимо при maxAttempts >= 1; защита от вырожденной конфигурации.
    return { ...base, status: 'FAILED', attempts: 0, errorMessage: 'maxAttempts < 1' };
  }
}
