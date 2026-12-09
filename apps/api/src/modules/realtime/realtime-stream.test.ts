import { describe, expect, it } from 'vitest';
import type { MessageEvent } from '@nestjs/common';
import type { AuthUser } from '@anime-pizza/contracts';
import { firstValueFrom, take, timeout, toArray } from 'rxjs';
import { RealtimeService } from './realtime.service.js';
import { OutboxEventProcessor } from './outbox/outbox-processor.js';
import { decodeJwtExpiryEpochSeconds, extractBearerToken } from './jwt-expiry.js';
import type {
  StreamAccessCheck,
  StreamAccessDecision,
  StreamAccessPort,
} from './stream-access.port.js';
import { DomainEventDispatcher } from '../business-processes/application/events/event-dispatcher.js';
import type { InboxPort } from '../business-processes/application/events/observer-ports.js';
import { ProcessExecutionRecorder } from '../business-processes/application/process-execution-recorder.js';
import type { OutboxStorePort } from './outbox/outbox-store.port.js';

function makeToken(expEpochSeconds: number): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify({ sub: 'user-1', exp: expEpochSeconds })).toString(
    'base64url',
  );
  return `${header}.${payload}.signature`;
}

const noopInbox: InboxPort = {
  hasProcessed: () => Promise.resolve(true), // считаем всё обработанным — observers не выполняются
  markProcessed: () => Promise.resolve(),
  markFailed: () => Promise.resolve(),
};

const noopStore: OutboxStorePort = {
  claimPendingBatch: () => Promise.resolve([]),
  markPublished: () => Promise.resolve(false),
  rescheduleForRetry: () => Promise.resolve(),
  loadOrderRouting: () => Promise.resolve(null),
};

function buildService(options: {
  access: StreamAccessPort;
  heartbeatMs?: number;
  revalidateMs?: number;
}) {
  const dispatcher = new DomainEventDispatcher([], noopInbox);
  const recorder = new ProcessExecutionRecorder({
    nextSequenceNo: () => Promise.resolve(1),
    appendStep: () => Promise.resolve(),
    listSteps: () => Promise.resolve([]),
  });
  const processor = new OutboxEventProcessor(noopStore, dispatcher, recorder);
  const service = new RealtimeService(processor, options.access, {
    heartbeatIntervalMs: options.heartbeatMs ?? 10,
    accessRevalidateIntervalMs: options.revalidateMs ?? 20,
  });
  return { service, processor };
}

const alwaysAllowed: StreamAccessPort = {
  check: () => Promise.resolve({ allowed: true }),
};

const CUSTOMER: AuthUser = {
  id: 'customer-1',
  email: 'c@example.com',
  name: 'Клиент',
  role: 'CUSTOMER',
};

function dataOf(event: MessageEvent): Record<string, unknown> {
  return event.data as Record<string, unknown>;
}

describe('jwt-expiry helpers', () => {
  it('извлекает exp из JWT и парсит Bearer-заголовок', () => {
    const token = makeToken(1_900_000_000);
    expect(decodeJwtExpiryEpochSeconds(token)).toBe(1_900_000_000);
    expect(extractBearerToken(`Bearer ${token}`)).toBe(token);
    expect(extractBearerToken(undefined)).toBeUndefined();
    expect(decodeJwtExpiryEpochSeconds('not-a-jwt')).toBeNull();
  });
});

describe('RealtimeService SSE', () => {
  it('отправляет connected и heartbeat, фильтрует события по владению заказом', async () => {
    const { service, processor } = buildService({ access: alwaysAllowed });
    const received: MessageEvent[] = [];
    const sub = service.stream(CUSTOMER).subscribe((event) => received.push(event));

    processor.publishedEvents.next({
      id: 'e1',
      type: 'OrderCreated',
      orderId: 'order-1',
      customerId: 'customer-1',
      courierId: null,
      occurredAt: new Date().toISOString(),
      orderVersion: 1,
      payload: {},
    });
    processor.publishedEvents.next({
      id: 'e2',
      type: 'OrderCreated',
      orderId: 'order-2',
      customerId: 'other-customer',
      courierId: null,
      occurredAt: new Date().toISOString(),
      orderVersion: 1,
      payload: {},
    });
    await new Promise((resolve) => setTimeout(resolve, 40));
    sub.unsubscribe();

    const types = received.map((event) => dataOf(event)['type']);
    expect(types[0]).toBe('connected');
    expect(types).toContain('heartbeat');
    // Событие чужого заказа отфильтровано.
    const orderEvents = received.filter((event) => event.id !== undefined);
    expect(orderEvents.map((event) => event.id)).toEqual(['e1']);
  });

  it('завершает поток не позже exp access-токена с финальным session-expired', async () => {
    const { service, processor } = buildService({ access: alwaysAllowed });
    const exp = Math.floor(Date.now() / 1000) + 1; // истекает через ~1с
    const token = makeToken(exp);

    // Ждём события до завершения потока (exp + запас).
    const eventsPromise = firstValueFrom(
      service.stream(CUSTOMER, { accessToken: token }).pipe(toArray(), timeout(5_000)),
    );
    // Публикация после старта потока, но до истечения токена.
    processor.publishedEvents.next({
      id: 'e1',
      type: 'OrderCreated',
      orderId: 'order-1',
      customerId: 'customer-1',
      courierId: null,
      occurredAt: new Date().toISOString(),
      orderVersion: 1,
      payload: {},
    });

    const events = await eventsPromise;
    const last = events[events.length - 1]!;
    expect(dataOf(last)['type']).toBe('session-expired');
    // После session-expired поток завершён: toArray отработал.
    expect(events.some((event) => event.id === 'e1')).toBe(true);
  });

  it('просроченный токен закрывает поток немедленно', async () => {
    const { service } = buildService({ access: alwaysAllowed });
    const token = makeToken(Math.floor(Date.now() / 1000) - 10);

    const events = await firstValueFrom(
      service.stream(CUSTOMER, { accessToken: token }).pipe(toArray(), timeout(5_000)),
    );

    const types = events.map((event) => dataOf(event)['type']);
    expect(types).toContain('connected');
    expect(types[types.length - 1]).toBe('session-expired');
  });

  it('отзыв доступа (user деактивирован) закрывает поток с access-revoked', async () => {
    let checks = 0;
    const access: StreamAccessPort = {
      check: (_input: StreamAccessCheck): Promise<StreamAccessDecision> => {
        checks += 1;
        return Promise.resolve(
          checks < 2 ? { allowed: true } : { allowed: false, reason: 'USER_INACTIVE' },
        );
      },
    };
    const { service } = buildService({ access, revalidateMs: 15 });

    const events = await firstValueFrom(
      service.stream(CUSTOMER).pipe(toArray(), timeout(5_000)),
    );

    const last = events[events.length - 1]!;
    expect(dataOf(last)['type']).toBe('access-revoked');
    expect(dataOf(last)['reason']).toBe('USER_INACTIVE');
  });

  it('потеря назначения курьера по конкретному заказу → access-revoked ORDER_ACCESS_REVOKED', async () => {
    const courier: AuthUser = { id: 'courier-1', email: 'k@example.com', name: 'Курьер', role: 'COURIER' };
    const access: StreamAccessPort = {
      check: () => Promise.resolve({ allowed: false, reason: 'ORDER_ACCESS_REVOKED' }),
    };
    const { service } = buildService({ access, revalidateMs: 15 });

    const events = await firstValueFrom(
      service.stream(courier, { orderId: 'order-1' }).pipe(toArray(), timeout(5_000)),
    );

    const last = events[events.length - 1]!;
    expect(dataOf(last)).toMatchObject({ type: 'access-revoked', reason: 'ORDER_ACCESS_REVOKED' });
  });

  it('фильтрация по orderId в потоке конкретного заказа', async () => {
    const { service, processor } = buildService({ access: alwaysAllowed });
    const received: MessageEvent[] = [];
    const sub = service
      .stream(CUSTOMER, { orderId: 'order-1' })
      .pipe(take(3))
      .subscribe((event) => received.push(event));

    const base = {
      customerId: 'customer-1',
      courierId: null,
      occurredAt: new Date().toISOString(),
      orderVersion: 1,
      payload: {},
    };
    processor.publishedEvents.next({ ...base, id: 'other', type: 'X', orderId: 'order-2' });
    processor.publishedEvents.next({ ...base, id: 'mine', type: 'X', orderId: 'order-1' });
    await new Promise((resolve) => setTimeout(resolve, 30));
    sub.unsubscribe();

    expect(received.filter((e) => e.id !== undefined).map((e) => e.id)).toEqual(['mine']);
  });
});
