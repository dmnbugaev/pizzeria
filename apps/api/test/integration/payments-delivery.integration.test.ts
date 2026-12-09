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

describe('Платежи, возвраты и доставка (integration)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let admin: Session;
  let kitchen: Session;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = prismaOf(app);
    await resetDatabase(prisma);
    await seedTestData(prisma);
    admin = await loginAdmin(app);
    kitchen = await loginKitchen(app);
  }, 60_000);

  afterAll(async () => {
    await app?.close();
  });

  async function confirmByAdmin(orderId: string): Promise<void> {
    const current = await getOrder(app, admin, orderId);
    await postAction(app, admin, `/api/admin/orders/${orderId}/confirm`, current.version, { expectedStatus: 201 });
  }

  async function driveKitchenToReady(orderId: string): Promise<void> {
    let current = await getOrder(app, admin, orderId);
    await postAction(app, kitchen, `/api/kitchen/orders/${orderId}/start`, current.version, { expectedStatus: 201 });
    current = await getOrder(app, admin, orderId);
    await api(app).post(`/api/kitchen/orders/${orderId}/complete-cooking`)
      .set('Authorization', `Bearer ${kitchen.token}`).send({ expectedVersion: current.version }).expect(201);
    current = await getOrder(app, admin, orderId);
    await api(app).post(`/api/kitchen/orders/${orderId}/quality-check`)
      .set('Authorization', `Bearer ${kitchen.token}`).send({ expectedVersion: current.version, passed: true }).expect(201);
    current = await getOrder(app, admin, orderId);
    await api(app).post(`/api/kitchen/orders/${orderId}/package`)
      .set('Authorization', `Bearer ${kitchen.token}`).expect(201);
    await api(app).post(`/api/kitchen/orders/${orderId}/ready`)
      .set('Authorization', `Bearer ${kitchen.token}`).send({ expectedVersion: (await getOrder(app, admin, orderId)).version })
      .expect(201);
  }

  describe('онлайн-оплата: ошибка и повтор', () => {
    it('неуспешная оплата → PAYMENT_FAILED, повтор → PENDING_CONFIRMATION с PAID платежом', async () => {
      const customer = await registerCustomer(app);
      const order = await checkoutOrder(app, customer, { paymentMethod: 'ONLINE' });
      expect(order.status).toBe('PENDING_PAYMENT');

      // Оплата отклонена провайдером
      const failed = await api(app)
        .post(`/api/orders/${order.orderId}/payments`)
        .set('Authorization', `Bearer ${customer.token}`)
        .send({ idempotencyKey: randomUUID(), simulateFailure: true })
        .expect(201);
      expect(failed.body.status).toBe('PAYMENT_FAILED');
      expect(failed.body.paymentStatus).toBe('FAILED');

      let payment = await prisma.payment.findUniqueOrThrow({
        where: { orderId: order.orderId }, include: { attempts: true },
      });
      expect(payment.status).toBe('FAILED');
      expect(payment.attempts).toHaveLength(1);
      expect(payment.attempts[0]?.status).toBe('FAILED');

      // Повторная попытка успешна
      const retried = await api(app)
        .post(`/api/payments/${order.orderId}/retry`)
        .set('Authorization', `Bearer ${customer.token}`)
        .send({ idempotencyKey: randomUUID() })
        .expect(201);
      expect(retried.body.status).toBe('PENDING_CONFIRMATION');
      expect(retried.body.paymentStatus).toBe('PAID');

      payment = await prisma.payment.findUniqueOrThrow({
        where: { orderId: order.orderId }, include: { attempts: { orderBy: { attemptNo: 'asc' } } },
      });
      expect(payment.status).toBe('PAID');
      expect(payment.paidAt).not.toBeNull();
      expect(payment.attempts.map((attempt) => attempt.status)).toEqual(['FAILED', 'SUCCEEDED']);

      const persisted = await prisma.order.findUniqueOrThrow({ where: { id: order.orderId } });
      expect(persisted.status).toBe('PENDING_CONFIRMATION');
      const history = await prisma.orderStatusHistory.findMany({
        where: { orderId: order.orderId }, orderBy: { createdAt: 'asc' },
      });
      expect(history.map((entry) => entry.toStatus)).toEqual([
        'CREATED', 'PENDING_PAYMENT', 'PAYMENT_FAILED', 'PENDING_PAYMENT', 'PENDING_CONFIRMATION',
      ]);
    });

    it('идемпотентный replay оплаты: тот же ключ → тот же ответ без новой попытки', async () => {
      const customer = await registerCustomer(app);
      const order = await checkoutOrder(app, customer, { paymentMethod: 'ONLINE' });
      const idempotencyKey = randomUUID();

      const first = await api(app)
        .post(`/api/orders/${order.orderId}/payments`)
        .set('Authorization', `Bearer ${customer.token}`)
        .send({ idempotencyKey })
        .expect(201);
      const replay = await api(app)
        .post(`/api/orders/${order.orderId}/payments`)
        .set('Authorization', `Bearer ${customer.token}`)
        .send({ idempotencyKey })
        .expect(201);

      expect(replay.body).toEqual(first.body);
      const attempts = await prisma.paymentAttempt.count({
        where: { payment: { orderId: order.orderId } },
      });
      expect(attempts).toBe(1);
    });

    it('тот же ключ оплаты с другим payload → 409 RESOURCE_CONFLICT', async () => {
      const customer = await registerCustomer(app);
      const order = await checkoutOrder(app, customer, { paymentMethod: 'ONLINE' });
      const idempotencyKey = randomUUID();
      await api(app)
        .post(`/api/orders/${order.orderId}/payments`)
        .set('Authorization', `Bearer ${customer.token}`)
        .send({ idempotencyKey })
        .expect(201);

      const conflict = await api(app)
        .post(`/api/orders/${order.orderId}/payments`)
        .set('Authorization', `Bearer ${customer.token}`)
        .send({ idempotencyKey, simulateFailure: true })
        .expect(409);
      expect(conflict.body.code).toBe('RESOURCE_CONFLICT');
    });

    it('оплата уже оплаченного заказа → 409 INVALID_ORDER_TRANSITION', async () => {
      const customer = await registerCustomer(app);
      const order = await checkoutOrder(app, customer, { paymentMethod: 'ONLINE' });
      await api(app)
        .post(`/api/orders/${order.orderId}/payments`)
        .set('Authorization', `Bearer ${customer.token}`)
        .send({ idempotencyKey: randomUUID() })
        .expect(201);

      const response = await api(app)
        .post(`/api/orders/${order.orderId}/payments`)
        .set('Authorization', `Bearer ${customer.token}`)
        .send({ idempotencyKey: randomUUID() })
        .expect(409);
      expect(response.body.code).toBe('INVALID_ORDER_TRANSITION');
    });

    it('оплата чужого заказа → 404, платёж не затронут', async () => {
      const alice = await registerCustomer(app);
      const bob = await registerCustomer(app);
      const order = await checkoutOrder(app, alice, { paymentMethod: 'ONLINE' });

      const response = await api(app)
        .post(`/api/orders/${order.orderId}/payments`)
        .set('Authorization', `Bearer ${bob.token}`)
        .send({ idempotencyKey: randomUUID() })
        .expect(404);
      expect(response.body.code).toBe('NOT_FOUND');
      const payment = await prisma.payment.findUniqueOrThrow({ where: { orderId: order.orderId } });
      expect(payment.status).toBe('PENDING');
    });
  });

  describe('возвраты', () => {
    it('возврат оплаченного заказа после отмены: REFUNDED, повторный возврат → 409 без двойного эффекта', async () => {
      const customer = await registerCustomer(app);
      const order = await checkoutOrder(app, customer, { paymentMethod: 'ONLINE' });
      await api(app)
        .post(`/api/orders/${order.orderId}/payments`)
        .set('Authorization', `Bearer ${customer.token}`)
        .send({ idempotencyKey: randomUUID() })
        .expect(201);

      // Новое правило: возврат только для закрытых заказов — активный заказ
      // сначала отменяется (отмена создаёт pending-возврат, который подхватывает endpoint).
      await api(app)
        .post(`/api/orders/${order.orderId}/cancel`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ reason: 'Клиент отказался от заказа' })
        .expect(201);

      const refund = await api(app)
        .post(`/api/admin/orders/${order.orderId}/refund`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ idempotencyKey: randomUUID(), reason: 'Клиент отказался от заказа' })
        .expect(201);
      expect(refund.body.status).toBe('REFUNDED');

      let payment = await prisma.payment.findUniqueOrThrow({
        where: { orderId: order.orderId }, include: { refunds: true },
      });
      expect(payment.status).toBe('REFUNDED');
      expect(payment.refunds).toHaveLength(1);
      expect(payment.refunds[0]?.status).toBe('SUCCEEDED');

      // Повторный возврат (даже с новым ключом) отклоняется
      const duplicate = await api(app)
        .post(`/api/admin/orders/${order.orderId}/refund`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ idempotencyKey: randomUUID(), reason: 'Повторная попытка возврата' })
        .expect(409);
      expect(duplicate.body.code).toBe('REFUND_ALREADY_PROCESSED');

      payment = await prisma.payment.findUniqueOrThrow({
        where: { orderId: order.orderId }, include: { refunds: true },
      });
      expect(payment.status).toBe('REFUNDED');
      expect(payment.refunds).toHaveLength(1);
    });

    it('возврат неоплаченного заказа → 409 INVALID_ORDER_TRANSITION', async () => {
      const customer = await registerCustomer(app);
      const order = await checkoutOrder(app, customer, { paymentMethod: 'ONLINE' });

      const response = await api(app)
        .post(`/api/admin/orders/${order.orderId}/refund`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ idempotencyKey: randomUUID(), reason: 'Попытка вернуть неоплаченное' })
        .expect(409);
      expect(response.body.code).toBe('INVALID_ORDER_TRANSITION');
      expect(await prisma.refund.count({ where: { payment: { orderId: order.orderId } } })).toBe(0);
    });

    it('покупатель не может инициировать возврат → 403', async () => {
      const customer = await registerCustomer(app);
      const order = await checkoutOrder(app, customer, { paymentMethod: 'ONLINE' });
      await api(app)
        .post(`/api/orders/${order.orderId}/payments`)
        .set('Authorization', `Bearer ${customer.token}`)
        .send({ idempotencyKey: randomUUID() })
        .expect(201);

      await api(app)
        .post(`/api/admin/orders/${order.orderId}/refund`)
        .set('Authorization', `Bearer ${customer.token}`)
        .send({ idempotencyKey: randomUUID(), reason: 'Сам себе возврат' })
        .expect(403);
      const payment = await prisma.payment.findUniqueOrThrow({ where: { orderId: order.orderId } });
      expect(payment.status).toBe('PAID');
    });
  });

  describe('доставка и курьеры', () => {
    it('полный цикл доставки: назначение курьера → чужой курьер отклонён → доставка завершена', async () => {
      const customer = await registerCustomer(app);
      const courier = await loginCourier(app);
      const courier2 = await loginCourier2(app);
      const order = await checkoutOrder(app, customer, { paymentMethod: 'ONLINE', fulfillmentMethod: 'DELIVERY' });

      // Оплата онлайн и подтверждение
      await api(app)
        .post(`/api/orders/${order.orderId}/payments`)
        .set('Authorization', `Bearer ${customer.token}`)
        .send({ idempotencyKey: randomUUID() })
        .expect(201);
      await confirmByAdmin(order.orderId);
      await driveKitchenToReady(order.orderId);

      // Назначение курьера
      const readyOrder = await getOrder(app, admin, order.orderId);
      expect(readyOrder.status).toBe('READY');
      const assigned = await api(app)
        .post(`/api/admin/orders/${order.orderId}/assign-courier`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ expectedVersion: readyOrder.version, courierId: courier.userId })
        .expect(201);
      expect(assigned.body.to).toBe('DELIVERING');

      const delivery = await prisma.delivery.findUniqueOrThrow({ where: { orderId: order.orderId } });
      expect(delivery.courierId).toBe(courier.userId);
      expect(delivery.status).toBe('ASSIGNED');

      // Курьер видит доставку в своём списке
      const list = await api(app)
        .get('/api/courier/deliveries')
        .set('Authorization', `Bearer ${courier.token}`)
        .expect(200);
      expect((list.body as Array<{ id: string }>).map((item) => item.id)).toContain(delivery.id);

      // Чужой курьер не может завершить доставку
      const foreign = await api(app)
        .post(`/api/courier/deliveries/${delivery.id}/complete`)
        .set('Authorization', `Bearer ${courier2.token}`)
        .send({ orderId: order.orderId, expectedVersion: (await getOrder(app, admin, order.orderId)).version })
        .expect(403);
      expect(foreign.body.code).toBe('ACCESS_DENIED');
      expect((await getOrder(app, admin, order.orderId)).status).toBe('DELIVERING');

      // Назначенный курьер подтверждает выезд и завершает доставку
      await api(app)
        .post(`/api/courier/deliveries/${delivery.id}/confirm-feasibility`)
        .set('Authorization', `Bearer ${courier.token}`)
        .expect(201);
      const completed = await api(app)
        .post(`/api/courier/deliveries/${delivery.id}/complete`)
        .set('Authorization', `Bearer ${courier.token}`)
        .send({ orderId: order.orderId, expectedVersion: (await getOrder(app, admin, order.orderId)).version })
        .expect(201);
      expect(completed.body.to).toBe('COMPLETED');

      const finalDelivery = await prisma.delivery.findUniqueOrThrow({ where: { orderId: order.orderId } });
      expect(finalDelivery.status).toBe('DELIVERED');
      expect(finalDelivery.deliveredAt).not.toBeNull();
      expect((await getOrder(app, admin, order.orderId)).status).toBe('COMPLETED');
    });

    it('незакреплённая доставка: курьер без назначения получает 403', async () => {
      const customer = await registerCustomer(app);
      const courier = await loginCourier(app);
      const order = await checkoutOrder(app, customer, { paymentMethod: 'ONLINE', fulfillmentMethod: 'DELIVERY' });
      await api(app)
        .post(`/api/orders/${order.orderId}/payments`)
        .set('Authorization', `Bearer ${customer.token}`)
        .send({ idempotencyKey: randomUUID() })
        .expect(201);
      await confirmByAdmin(order.orderId);
      await driveKitchenToReady(order.orderId);

      const delivery = await prisma.delivery.findUniqueOrThrow({ where: { orderId: order.orderId } });
      expect(delivery.courierId).toBeNull();

      const response = await api(app)
        .post(`/api/courier/deliveries/${delivery.id}/complete`)
        .set('Authorization', `Bearer ${courier.token}`)
        .send({ orderId: order.orderId, expectedVersion: (await getOrder(app, admin, order.orderId)).version })
        .expect(403);
      expect(response.body.code).toBe('ACCESS_DENIED');
      expect((await getOrder(app, admin, order.orderId)).status).toBe('READY');
    });

    it('назначение несуществующего курьера → 404 и полный rollback транзакции', async () => {
      const customer = await registerCustomer(app);
      const order = await checkoutOrder(app, customer, { paymentMethod: 'ONLINE', fulfillmentMethod: 'DELIVERY' });
      await api(app)
        .post(`/api/orders/${order.orderId}/payments`)
        .set('Authorization', `Bearer ${customer.token}`)
        .send({ idempotencyKey: randomUUID() })
        .expect(201);
      await confirmByAdmin(order.orderId);
      await driveKitchenToReady(order.orderId);

      const before = await getOrder(app, admin, order.orderId);
      const historyBefore = await prisma.orderStatusHistory.count({ where: { orderId: order.orderId } });

      await api(app)
        .post(`/api/admin/orders/${order.orderId}/assign-courier`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ expectedVersion: before.version, courierId: randomUUID() })
        .expect(404);

      // Транзакция откатилась: статус, версия и история не изменились
      const after = await getOrder(app, admin, order.orderId);
      expect(after.status).toBe('READY');
      expect(after.version).toBe(before.version);
      expect(await prisma.orderStatusHistory.count({ where: { orderId: order.orderId } })).toBe(historyBefore);
      const delivery = await prisma.delivery.findUniqueOrThrow({ where: { orderId: order.orderId } });
      expect(delivery.courierId).toBeNull();
      expect(delivery.status).toBe('PENDING');
    });

    it('отложенная оплата при доставке: сбор только назначенным курьером, затем завершение', async () => {
      const customer = await registerCustomer(app);
      const courier = await loginCourier(app);
      const courier2 = await loginCourier2(app);
      const order = await checkoutOrder(app, customer, { paymentMethod: 'ON_RECEIPT', fulfillmentMethod: 'DELIVERY' });
      await confirmByAdmin(order.orderId);
      await driveKitchenToReady(order.orderId);

      // Неназначенный курьер не может собрать оплату
      await api(app)
        .post(`/api/orders/${order.orderId}/collect-payment`)
        .set('Authorization', `Bearer ${courier2.token}`)
        .send({ idempotencyKey: randomUUID() })
        .expect(403);

      // Назначаем курьера, он собирает оплату и завершает доставку
      const readyOrder = await getOrder(app, admin, order.orderId);
      await api(app)
        .post(`/api/admin/orders/${order.orderId}/assign-courier`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ expectedVersion: readyOrder.version, courierId: courier.userId })
        .expect(201);

      const collect = await api(app)
        .post(`/api/orders/${order.orderId}/collect-payment`)
        .set('Authorization', `Bearer ${courier.token}`)
        .send({ idempotencyKey: randomUUID() })
        .expect(201);
      expect(collect.body.paymentStatus).toBe('PAID');

      const delivery = await prisma.delivery.findUniqueOrThrow({ where: { orderId: order.orderId } });
      const completed = await api(app)
        .post(`/api/courier/deliveries/${delivery.id}/complete`)
        .set('Authorization', `Bearer ${courier.token}`)
        .send({ orderId: order.orderId, expectedVersion: (await getOrder(app, admin, order.orderId)).version })
        .expect(201);
      expect(completed.body.to).toBe('COMPLETED');
    });

    it('невалидный переход: START_COOKING для READY заказа → 409 без побочных эффектов', async () => {
      const customer = await registerCustomer(app);
      const order = await checkoutOrder(app, customer, { paymentMethod: 'ONLINE', fulfillmentMethod: 'DELIVERY' });
      await api(app)
        .post(`/api/orders/${order.orderId}/payments`)
        .set('Authorization', `Bearer ${customer.token}`)
        .send({ idempotencyKey: randomUUID() })
        .expect(201);
      await confirmByAdmin(order.orderId);
      await driveKitchenToReady(order.orderId);

      const before = await getOrder(app, admin, order.orderId);
      const response = await api(app)
        .post(`/api/kitchen/orders/${order.orderId}/start`)
        .set('Authorization', `Bearer ${kitchen.token}`)
        .send({ expectedVersion: before.version })
        .expect(409);
      expect(response.body.code).toBe('INVALID_ORDER_TRANSITION');
      const after = await getOrder(app, admin, order.orderId);
      expect(after.status).toBe('READY');
      expect(after.version).toBe(before.version);
    });
  });
});
