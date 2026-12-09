import '../setup/test-env.js';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import type { PrismaService } from '../../src/infrastructure/prisma/prisma.service.js';
import { api, createTestApp, prismaOf } from '../setup/test-app.js';
import { resetDatabase, seedTestData } from '../setup/fixtures.js';
import {
  checkoutOrder, getOrder, loginAdmin, loginCourier, loginCourier2, loginKitchen,
  postAction, registerCustomer, type Session,
} from '../setup/flows.js';

/** Рекурсивно собирает все ключи объекта/массива из ответа API. */
function collectKeys(value: unknown, keys: string[] = []): string[] {
  if (Array.isArray(value)) {
    for (const item of value) collectKeys(item, keys);
  } else if (value && typeof value === 'object') {
    for (const [key, nested] of Object.entries(value)) {
      keys.push(key);
      collectKeys(nested, keys);
    }
  }
  return keys;
}

/** Ключи, которые никогда не должны покидать API. */
const FORBIDDEN_KEYS = ['passwordHash', 'idempotencyKey', 'operationKey'];

function expectNoForbiddenKeys(payload: unknown): void {
  const keys = collectKeys(payload);
  for (const forbidden of FORBIDDEN_KEYS) {
    expect(keys).not.toContain(forbidden);
  }
}

describe('Security: scope заказов и утечки в ответах (integration)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let admin: Session;
  let kitchen: Session;
  let courier: Session;
  let courier2: Session;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = prismaOf(app);
    await resetDatabase(prisma);
    await seedTestData(prisma);
    admin = await loginAdmin(app);
    kitchen = await loginKitchen(app);
    courier = await loginCourier(app);
    courier2 = await loginCourier2(app);
  }, 60_000);

  afterAll(async () => {
    await app?.close();
  });

  function bearer(session: Session): string {
    return `Bearer ${session.token}`;
  }

  async function confirmByAdmin(orderId: string): Promise<void> {
    const current = await getOrder(app, admin, orderId);
    await postAction(app, admin, `/api/admin/orders/${orderId}/confirm`, current.version, { expectedStatus: 201 });
  }

  async function driveKitchenToReady(orderId: string): Promise<void> {
    let current = await getOrder(app, admin, orderId);
    await postAction(app, kitchen, `/api/kitchen/orders/${orderId}/start`, current.version, { expectedStatus: 201 });
    current = await getOrder(app, admin, orderId);
    await api(app).post(`/api/kitchen/orders/${orderId}/complete-cooking`)
      .set('Authorization', bearer(kitchen)).send({ expectedVersion: current.version }).expect(201);
    current = await getOrder(app, admin, orderId);
    await api(app).post(`/api/kitchen/orders/${orderId}/quality-check`)
      .set('Authorization', bearer(kitchen)).send({ expectedVersion: current.version, passed: true }).expect(201);
    current = await getOrder(app, admin, orderId);
    await api(app).post(`/api/kitchen/orders/${orderId}/package`)
      .set('Authorization', bearer(kitchen)).expect(201);
    await api(app).post(`/api/kitchen/orders/${orderId}/ready`)
      .set('Authorization', bearer(kitchen)).send({ expectedVersion: (await getOrder(app, admin, orderId)).version })
      .expect(201);
  }

  /**
   * Заказ с доставкой (ON_RECEIPT), доведённый до READY, назначенный курьеру,
   * оплата собрана курьером (PAID) — без обращения к демо-провайдеру онлайн-оплаты.
   */
  async function makeAssignedDelivery(courierSession: Session): Promise<{ orderId: string; deliveryId: string }> {
    const customer = await registerCustomer(app);
    const order = await checkoutOrder(app, customer, { paymentMethod: 'ON_RECEIPT', fulfillmentMethod: 'DELIVERY' });
    await confirmByAdmin(order.orderId);
    await driveKitchenToReady(order.orderId);
    const ready = await getOrder(app, admin, order.orderId);
    expect(ready.status).toBe('READY');
    await api(app)
      .post(`/api/admin/orders/${order.orderId}/assign-courier`)
      .set('Authorization', bearer(admin))
      .send({ expectedVersion: ready.version, courierId: courierSession.userId })
      .expect(201);
    const collected = await api(app)
      .post(`/api/orders/${order.orderId}/collect-payment`)
      .set('Authorization', bearer(courierSession))
      .send({ idempotencyKey: randomUUID() })
      .expect(201);
    expect(collected.body.paymentStatus).toBe('PAID');
    const delivery = await prisma.delivery.findUniqueOrThrow({ where: { orderId: order.orderId } });
    expect(delivery.courierId).toBe(courierSession.userId);
    return { orderId: order.orderId, deliveryId: delivery.id };
  }

  describe('GET /orders: scope по ролям', () => {
    it('CUSTOMER видит только свои заказы', async () => {
      const alice = await registerCustomer(app);
      const bob = await registerCustomer(app);
      const aliceOrder = await checkoutOrder(app, alice, { paymentMethod: 'ON_RECEIPT' });
      const bobOrder = await checkoutOrder(app, bob, { paymentMethod: 'ON_RECEIPT' });

      const list = await api(app)
        .get('/api/orders')
        .set('Authorization', bearer(alice))
        .expect(200);
      const ids = (list.body.items as Array<{ id: string }>).map((item) => item.id);
      expect(ids).toContain(aliceOrder.orderId);
      expect(ids).not.toContain(bobOrder.orderId);
      expect(list.body.total).toBe(1);
    });

    it('COURIER видит только заказы, где delivery.courierId = он сам', async () => {
      const mine = await makeAssignedDelivery(courier);
      const foreign = await makeAssignedDelivery(courier2);

      const mineList = await api(app)
        .get('/api/orders')
        .set('Authorization', bearer(courier))
        .expect(200);
      const mineIds = (mineList.body.items as Array<{ id: string }>).map((item) => item.id);
      expect(mineIds).toContain(mine.orderId);
      expect(mineIds).not.toContain(foreign.orderId);

      const foreignList = await api(app)
        .get('/api/orders')
        .set('Authorization', bearer(courier2))
        .expect(200);
      const foreignIds = (foreignList.body.items as Array<{ id: string }>).map((item) => item.id);
      expect(foreignIds).toContain(foreign.orderId);
      expect(foreignIds).not.toContain(mine.orderId);
    });

    it('KITCHEN видит только операционные статусы, не всю историю', async () => {
      const customer = await registerCustomer(app);
      // PENDING_CONFIRMATION — ещё не подтверждён, кухне не виден
      const pending = await checkoutOrder(app, customer, { paymentMethod: 'ON_RECEIPT' });
      // CONFIRMED — операционный статус
      const confirmed = await checkoutOrder(app, customer, { paymentMethod: 'ON_RECEIPT' });
      await confirmByAdmin(confirmed.orderId);
      // CANCELLED — архивный статус
      const cancelled = await checkoutOrder(app, customer, { paymentMethod: 'ON_RECEIPT' });
      await api(app)
        .post(`/api/orders/${cancelled.orderId}/cancel`)
        .set('Authorization', bearer(customer))
        .send({ reason: 'Передумал заказывать' })
        .expect(201);

      const list = await api(app)
        .get('/api/orders?limit=100')
        .set('Authorization', bearer(kitchen))
        .expect(200);
      const items = list.body.items as Array<{ id: string; status: string }>;
      const ids = items.map((item) => item.id);
      expect(ids).toContain(confirmed.orderId);
      expect(ids).not.toContain(pending.orderId);
      expect(ids).not.toContain(cancelled.orderId);
      const allowed = ['CONFIRMED', 'COOKING', 'QUALITY_CHECK', 'REQUIRES_RESOLUTION', 'PACKAGING', 'READY'];
      for (const item of items) {
        expect(allowed).toContain(item.status);
      }
    });

    it('ADMIN видит заказы всех покупателей', async () => {
      const alice = await registerCustomer(app);
      const bob = await registerCustomer(app);
      const aliceOrder = await checkoutOrder(app, alice, { paymentMethod: 'ON_RECEIPT' });
      const bobOrder = await checkoutOrder(app, bob, { paymentMethod: 'ON_RECEIPT' });

      const list = await api(app)
        .get('/api/orders?limit=100')
        .set('Authorization', bearer(admin))
        .expect(200);
      const ids = (list.body.items as Array<{ id: string }>).map((item) => item.id);
      expect(ids).toContain(aliceOrder.orderId);
      expect(ids).toContain(bobOrder.orderId);
    });
  });

  describe('санитизация ответов', () => {
    it('GET /orders/:id и GET /orders не содержат passwordHash/idempotencyKey/operationKey рекурсивно', async () => {
      // Заказ с PAID-платежом, refunds-контекстом, доставкой и назначенным курьером —
      // максимальная вложенность payment/delivery/courier.
      const { orderId } = await makeAssignedDelivery(courier);

      const single = await api(app)
        .get(`/api/orders/${orderId}`)
        .set('Authorization', bearer(admin))
        .expect(200);
      expectNoForbiddenKeys(single.body);

      // Allowlist DTO платежа и доставки
      expect(single.body.payment).toMatchObject({ status: 'PAID' });
      expect(Object.keys(single.body.payment).sort()).toEqual(['amount', 'id', 'paidAt', 'refunds', 'status']);
      expect(single.body.delivery.courier).toMatchObject({ id: courier.userId });
      expect(typeof single.body.delivery.courier.name).toBe('string');
      expect(Object.keys(single.body.delivery).sort()).toEqual(
        ['addressSnapshot', 'courier', 'courierId', 'id', 'status'],
      );

      const list = await api(app)
        .get('/api/orders?limit=100')
        .set('Authorization', bearer(admin))
        .expect(200);
      expectNoForbiddenKeys(list.body);
    });

    it('ответы курьерских эндпоинтов не содержат passwordHash/idempotencyKey рекурсивно', async () => {
      const { orderId } = await makeAssignedDelivery(courier);

      const deliveries = await api(app)
        .get('/api/courier/deliveries')
        .set('Authorization', bearer(courier))
        .expect(200);
      expect((deliveries.body as Array<{ orderId: string }>).map((item) => item.orderId)).toContain(orderId);
      expectNoForbiddenKeys(deliveries.body);

      const assigned = await api(app)
        .get('/api/delivery/assigned')
        .set('Authorization', bearer(courier))
        .expect(200);
      expectNoForbiddenKeys(assigned.body);
    });
  });

  describe('courier complete: соответствие path deliveryId и body orderId', () => {
    it('чужой курьер → 403; mismatch deliveryId/orderId → 409, чужой заказ не завершается', async () => {
      const first = await makeAssignedDelivery(courier);
      const second = await makeAssignedDelivery(courier2);

      // Чужой курьер не может завершить доставку courier1 даже с корректным orderId
      const foreign = await api(app)
        .post(`/api/courier/deliveries/${first.deliveryId}/complete`)
        .set('Authorization', bearer(courier2))
        .send({ orderId: first.orderId, expectedVersion: (await getOrder(app, admin, first.orderId)).version })
        .expect(403);
      expect(foreign.body.code).toBe('ACCESS_DENIED');

      // Mismatch: path — доставка courier1 (заказ A), body.orderId — заказ B (courier2)
      const mismatch = await api(app)
        .post(`/api/courier/deliveries/${first.deliveryId}/complete`)
        .set('Authorization', bearer(courier))
        .send({ orderId: second.orderId, expectedVersion: (await getOrder(app, admin, second.orderId)).version })
        .expect(409);
      expect(mismatch.body.code).toBe('RESOURCE_CONFLICT');

      // Заказ B не завершён через чужой path, заказ A тоже не тронут
      expect((await getOrder(app, admin, second.orderId)).status).toBe('DELIVERING');
      expect((await getOrder(app, admin, first.orderId)).status).toBe('DELIVERING');
      const deliveryB = await prisma.delivery.findUniqueOrThrow({ where: { orderId: second.orderId } });
      expect(deliveryB.status).toBe('ASSIGNED');

      // Sanity: корректное завершение своей доставки по-прежнему работает
      await api(app)
        .post(`/api/courier/deliveries/${first.deliveryId}/confirm-feasibility`)
        .set('Authorization', bearer(courier))
        .expect(201);
      const completed = await api(app)
        .post(`/api/courier/deliveries/${first.deliveryId}/complete`)
        .set('Authorization', bearer(courier))
        .send({ orderId: first.orderId, expectedVersion: (await getOrder(app, admin, first.orderId)).version })
        .expect(201);
      expect(completed.body.to).toBe('COMPLETED');
      expect((await getOrder(app, admin, first.orderId)).status).toBe('COMPLETED');
    });
  });
});
