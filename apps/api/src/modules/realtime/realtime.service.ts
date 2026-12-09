import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import type { AuthUser } from '@anime-pizza/contracts';
import type { MessageEvent } from '@nestjs/common';
import {
  EMPTY,
  Observable,
  concat,
  filter,
  from,
  interval,
  map,
  merge,
  of,
  shareReplay,
  switchMap,
  take,
  takeUntil,
  timer,
} from 'rxjs';
import { decodeJwtExpiryEpochSeconds } from './jwt-expiry.js';
import { OutboxEventProcessor, type RealtimeEvent } from './outbox/outbox-processor.js';
import type { StreamAccessPort, StreamAccessRevocation } from './stream-access.port.js';

export interface RealtimeOptions {
  /** Период опроса outbox, мс. По умолчанию 750. */
  readonly pollIntervalMs?: number;
  /** Период heartbeat в SSE, мс. По умолчанию 15 000. */
  readonly heartbeatIntervalMs?: number;
  /** Период повторной проверки допуска подписки, мс. По умолчанию 30 000. */
  readonly accessRevalidateIntervalMs?: number;
}

export const REALTIME_OPTIONS = 'REALTIME_OPTIONS';

export interface StreamRequest {
  readonly orderId?: string;
  /** Исходный access-токен (для вычисления exp); уже проверен guard'ом. */
  readonly accessToken?: string | undefined;
}

interface StreamStop {
  readonly type: 'session-expired' | 'access-revoked';
  readonly reason?: StreamAccessRevocation;
}

const DEFAULTS: Required<Omit<RealtimeOptions, never>> = {
  pollIntervalMs: 750,
  heartbeatIntervalMs: 15_000,
  accessRevalidateIntervalMs: 30_000,
};

/**
 * SSE-фасад realtime: подписки на поток опубликованных outbox-событий.
 *
 * Жизненный цикл подписки:
 *  - поток завершается не позже exp access-токена (финальное событие
 *    'session-expired' — клиент обязан переподключиться со свежим токеном);
 *  - периодически проверяется допуск (isActive/роль/владение заказом или
 *    назначение курьером) через StreamAccessPort; при отзыве — финальное
 *    событие 'access-revoked' и закрытие потока;
 *  - события фильтруются по роли и владению заказом.
 */
@Injectable()
export class RealtimeService implements OnModuleInit, OnModuleDestroy {
  private timer: NodeJS.Timeout | null = null;
  private polling = false;
  private destroyed = false;
  private readonly logger = new Logger(RealtimeService.name);
  private readonly pollIntervalMs: number;
  private readonly heartbeatIntervalMs: number;
  private readonly accessRevalidateIntervalMs: number;

  constructor(
    private readonly processor: OutboxEventProcessor,
    private readonly access: StreamAccessPort,
    options: RealtimeOptions = {},
  ) {
    this.pollIntervalMs = options.pollIntervalMs ?? DEFAULTS.pollIntervalMs;
    this.heartbeatIntervalMs = options.heartbeatIntervalMs ?? DEFAULTS.heartbeatIntervalMs;
    this.accessRevalidateIntervalMs =
      options.accessRevalidateIntervalMs ?? DEFAULTS.accessRevalidateIntervalMs;
  }

  onModuleInit(): void {
    this.timer = setInterval(() => {
      void this.publishPending();
    }, this.pollIntervalMs);
  }

  onModuleDestroy(): void {
    this.destroyed = true;
    if (this.timer) {
      clearInterval(this.timer);
    }
    this.processor.complete();
  }

  /** Тик опроса outbox; публичный для ручного запуска в тестах/jobs. */
  async publishPending(): Promise<number> {
    if (this.polling || this.destroyed) {
      return 0;
    }
    this.polling = true;
    try {
      return await this.processor.processPending();
    } catch (error) {
      if (this.destroyed) return 0;
      this.logger.error('Outbox polling failed', error instanceof Error ? error.message : String(error));
      return 0;
    } finally {
      this.polling = false;
    }
  }

  stream(user: AuthUser, request: StreamRequest = {}): Observable<MessageEvent> {
    const orderId = request.orderId;
    const accessible = (event: RealtimeEvent): boolean => {
      if (orderId !== undefined && event.orderId !== orderId) {
        return false;
      }
      if (user.role === 'ADMIN' || user.role === 'KITCHEN') {
        return true;
      }
      if (user.role === 'CUSTOMER') {
        return event.customerId === user.id;
      }
      return user.role === 'COURIER' && event.courierId === user.id;
    };

    const stop$ = this.buildStopStream(user, request);
    const main$ = merge(
      of({
        data: { type: 'connected', occurredAt: new Date().toISOString() },
      } as MessageEvent),
      this.processor.publishedEvents.pipe(
        filter(accessible),
        map(
          (event) =>
            ({ id: event.id, type: event.type, data: event }) as MessageEvent,
        ),
      ),
      interval(this.heartbeatIntervalMs).pipe(
        map(
          () =>
            ({
              data: { type: 'heartbeat', occurredAt: new Date().toISOString() },
            }) as MessageEvent,
        ),
      ),
    ).pipe(takeUntil(stop$));

    // Финальное событие о причине закрытия — до завершения потока.
    const final$ = stop$.pipe(
      map(
        (stop) =>
          ({
            data: {
              type: stop.type,
              ...(stop.reason !== undefined ? { reason: stop.reason } : {}),
              occurredAt: new Date().toISOString(),
            },
          }) as MessageEvent,
      ),
    );
    return concat(main$, final$);
  }

  /** Сигнал завершения: истечение токена или отзыв доступа (что раньше). */
  private buildStopStream(user: AuthUser, request: StreamRequest): Observable<StreamStop> {
    const expSeconds =
      request.accessToken !== undefined
        ? decodeJwtExpiryEpochSeconds(request.accessToken)
        : null;
    const expiry$: Observable<StreamStop> =
      expSeconds !== null
        ? timer(Math.max(0, expSeconds * 1000 - Date.now())).pipe(
            map(() => ({ type: 'session-expired' as const })),
          )
        : EMPTY;

    const revocation$: Observable<StreamStop> = interval(
      this.accessRevalidateIntervalMs,
    ).pipe(
      switchMap(() =>
        from(
          this.access.check({
            userId: user.id,
            initialRole: user.role,
            ...(request.orderId !== undefined ? { orderId: request.orderId } : {}),
          }),
        ),
      ),
      filter((decision) => !decision.allowed),
      map((decision) => ({
        type: 'access-revoked' as const,
        reason: decision.reason ?? 'ORDER_ACCESS_REVOKED',
      })),
    );

    return merge(expiry$, revocation$).pipe(
      take(1),
      shareReplay({ bufferSize: 1, refCount: true }),
    );
  }
}
