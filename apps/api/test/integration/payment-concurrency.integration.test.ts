import '../setup/test-env.js';
import { createHash, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import type { PrismaService } from '../../src/infrastructure/prisma/prisma.service.js';
// Токен Nest DI берём из dist (см. test-app.ts): это тот же класс, что
// зарегистрирован в AppModule. API не подменяется — через сервис только
// управляем сценарием демо-провайдера («отложенное списание»), весь путь
// HTTP → сервис → адаптер → провайдер → БД выполняется по-настоящему.
import { PaymentOperationsService } from '../../dist/modules/payments/payment-operations.service.js';
import type { DemoPaymentProvider } from '../../dist/modules/integrations/demo-payments/demo-payment-provider.js';
import { api, createTestApp, prismaOf } from '../setup/test-app.js';
import { resetDatabase, seedTestData } from '../setup/fixtures.js';
import {
  checkoutOrder, getOrder, loginAdmin, loginKitchen,
  postAction, registerCustomer, type Session,
} from '../setup/flows.js';

/**
 * Конкурентные и crash-сценарии платёжных операций.
 *
 * Детерминизм параллельных тестов: не зависим от того, какой запрос
 * «победил», — проверяются только инварианты (одна попытка, один CAPTURED,
 * один возврат) и допустимые исходы (201 у победителя, у проигравшего —
 * либо тот же результат (adopt), либо 409).
 */
describe('Платежи: конкурентность и восстановление (integration)', () => {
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

  function payOrder(orderId: string, customer: Session, key: string, simulateFailure = false) {
    // НЕ async: возвращаем supertest Test-цепочку, чтобы вызывающий мог
    // использовать .expect(...) и получить response после await.
    return api(app)
      .post(`/api/orders/${orderId}/payments`)
      .set('Authorization', `Bearer ${customer.token}`)
      .send({ idempotencyKey: key, simulateFailure });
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
      .set('Authorization', `Bearer ${kitchen.token}`).send({ expectedVersion: current.version }).expect(201);
    current = await getOrder(app, admin, orderId);
    await api(app).post(`/api/kitchen/orders/${orderId}/quality-check`)
      .set('Authorization', `Bearer ${kitchen.token}`).send({ expectedVersion: current.version, passed: true }).expect(201);
    await api(app).post(`/api/kitchen/orders/${orderId}/package`)
      .set('Authorization', `Bearer ${kitchen.token}`).expect(201);
    await api(app).post(`/api/kitchen/orders/${orderId}/ready`)
      .set('Authorization', `Bearer ${kitchen.token}`).send({ expectedVersion: (await getOrder(app, admin, orderId)).version })
      .expect(201);
  }

  describe('онлайн-оплата', () => {
    it('параллельные запросы с РАЗНЫМИ ключами не создают два CAPTURED', async () => {
      const customer = await registerCustomer(app);
      const order = await checkoutOrder(app, customer, { paymentMethod: 'ONLINE' });

      const [first, second] = await Promise.all([
        payOrder(order.orderId, customer, randomUUID()),
        payOrder(order.orderId, customer, randomUUID()),
      ]);

      const statuses = [first.status, second.status].sort();
      // Победитель — 201; проигравший — либо adopt результата (201), либо 409.
      expect(statuses[1]).toBe(201);
      expect([201, 409]).toContain(statuses[0]);
      if (statuses[0] === 201) expect(second.body).toEqual(first.body);

      const payment = await prisma.payment.findUniqueOrThrow({
        where: { orderId: order.orderId },
        include: { attempts: true },
      });
      expect(payment.status).toBe('PAID');
      // Ровно одна попытка и один invoice у провайдера — двойного списания нет.
      expect(payment.attempts).toHaveLength(1);
      expect(payment.attempts[0]?.status).toBe('SUCCEEDED');
      expect(payment.transactionRef).toMatch(new RegExp(`^${payment.id}:INV-\\d{6}$`));
      expect((await getOrder(app, customer, order.orderId)).status).toBe('PENDING_CONFIRMATION');
    });

    it('same-key replay: идентичный ответ, новых попыток нет', async () => {
      const customer = await registerCustomer(app);
      const order = await checkoutOrder(app, customer, { paymentMethod: 'ONLINE' });
      const key = randomUUID();

      const first = await payOrder(order.orderId, customer, key).expect(201);
      const replay = await payOrder(order.orderId, customer, key).expect(201);

      expect(replay.body).toEqual(first.body);
      expect(
        await prisma.paymentAttempt.count({ where: { payment: { orderId: order.orderId } } }),
      ).toBe(1);
    });

    it('cross-customer: один и тот же ключ у разных покупателей не конфликтует', async () => {
      const alice = await registerCustomer(app);
      const bob = await registerCustomer(app);
      const orderA = await checkoutOrder(app, alice, { paymentMethod: 'ONLINE' });
      const orderB = await checkoutOrder(app, bob, { paymentMethod: 'ONLINE' });
      const sharedKey = randomUUID();

      const [paidA, paidB] = await Promise.all([
        payOrder(orderA.orderId, alice, sharedKey).expect(201),
        payOrder(orderB.orderId, bob, sharedKey).expect(201),
      ]);

      expect(paidA.body.paymentStatus).toBe('PAID');
      expect(paidB.body.paymentStatus).toBe('PAID');
      expect(paidA.body.orderId).toBe(orderA.orderId);
      expect(paidB.body.orderId).toBe(orderB.orderId);
      // У каждого платежа ровно одна успешная попытка.
      for (const orderId of [orderA.orderId, orderB.orderId]) {
        const payment = await prisma.payment.findUniqueOrThrow({
          where: { orderId },
          include: { attempts: true },
        });
        expect(payment.status).toBe('PAID');
        expect(payment.attempts).toHaveLength(1);
        expect(payment.attempts[0]?.status).toBe('SUCCEEDED');
      }
    });

    it('crash после provider call: повтор с новым ключом реконсилирует застрявшую PROCESSING-попытку', async () => {
      const customer = await registerCustomer(app);
      const order = await checkoutOrder(app, customer, { paymentMethod: 'ONLINE' });
      const payment = await prisma.payment.findUniqueOrThrow({ where: { orderId: order.orderId } });

      // Симулируем crash: попытка зафиксирована как PROCESSING до вызова
      // провайдера (ответ клиенту потерян, финализации не было).
      const stuck = await prisma.paymentAttempt.create({
        data: {
          paymentId: payment.id,
          attemptNo: 1,
          amount: payment.amount,
          status: 'PROCESSING',
          operationKey: `pay:${payment.id}:${randomUUID()}`,
        },
      });

      const recovered = await payOrder(order.orderId, customer, randomUUID()).expect(201);
      expect(recovered.body.paymentStatus).toBe('PAID');

      const attempts = await prisma.paymentAttempt.findMany({ where: { paymentId: payment.id } });
      // Новая попытка НЕ создавалась: застрявшая принята и финализирована.
      expect(attempts).toHaveLength(1);
      expect(attempts[0]?.id).toBe(stuck.id);
      expect(attempts[0]?.status).toBe('SUCCEEDED');
      expect(attempts[0]?.providerRef).toMatch(/^INV-\d{6}$/);
      const finalPayment = await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } });
      expect(finalPayment.status).toBe('PAID');
      expect((await getOrder(app, customer, order.orderId)).status).toBe('PENDING_CONFIRMATION');
    });

    it('crash с тем же ключом: takeover in-progress записи без зависшего состояния', async () => {
      const customer = await registerCustomer(app);
      const order = await checkoutOrder(app, customer, { paymentMethod: 'ONLINE' });
      const payment = await prisma.payment.findUniqueOrThrow({ where: { orderId: order.orderId } });
      const key = randomUUID();

      // Симулируем crash после claim идемпотентности и создания попытки:
      // запись без ответа + PROCESSING-попытка с operationKey этого ключа.
      // requestHash вычисляется ровно так же, как в сервисе
      // (sha256 от JSON.stringify({ paymentId, simulateFailure: false })).
      const requestHash = createHash('sha256')
        .update(JSON.stringify({ paymentId: payment.id, simulateFailure: false }))
        .digest('hex');
      await prisma.idempotencyRecord.create({
        data: {
          scope: `online-payment:${customer.userId}`,
          key,
          requestHash,
          expiresAt: new Date(Date.now() + 86_400_000),
        },
      });
      await prisma.paymentAttempt.create({
        data: {
          paymentId: payment.id,
          attemptNo: 1,
          amount: payment.amount,
          status: 'PROCESSING',
          operationKey: `pay:${payment.id}:${key}`,
        },
      });

      const recovered = await payOrder(order.orderId, customer, key).expect(201);
      expect(recovered.body.paymentStatus).toBe('PAID');

      // Повторный replay возвращает тот же ответ.
      const replay = await payOrder(order.orderId, customer, key).expect(201);
      expect(replay.body).toEqual(recovered.body);
      expect(await prisma.paymentAttempt.count({ where: { paymentId: payment.id } })).toBe(1);
    });

    it('retry принимает Payment.id (не orderId) и не обходит ownership', async () => {
      const customer = await registerCustomer(app);
      const stranger = await registerCustomer(app);
      const order = await checkoutOrder(app, customer, { paymentMethod: 'ONLINE' });
      await payOrder(order.orderId, customer, randomUUID(), true).expect(201);
      const payment = await prisma.payment.findUniqueOrThrow({
        where: { orderId: order.orderId },
        include: { attempts: true },
      });
      expect(payment.status).toBe('FAILED');

      // Чужой paymentId → 404, не 200/409.
      await api(app)
        .post(`/api/payments/${payment.id}/retry`)
        .set('Authorization', `Bearer ${stranger.token}`)
        .send({ idempotencyKey: randomUUID() })
        .expect(404);

      // Владелец повторяет по Payment.id.
      const retried = await api(app)
        .post(`/api/payments/${payment.id}/retry`)
        .set('Authorization', `Bearer ${customer.token}`)
        .send({ idempotencyKey: randomUUID() })
        .expect(201);
      expect(retried.body.paymentStatus).toBe('PAID');
      expect(retried.body.status).toBe('PENDING_CONFIRMATION');

      const attempts = await prisma.paymentAttempt.findMany({
        where: { paymentId: payment.id },
        orderBy: { attemptNo: 'asc' },
      });
      expect(attempts.map((attempt) => attempt.status)).toEqual(['FAILED', 'SUCCEEDED']);
    });

    describe('отложенное списание провайдера (PENDING)', () => {
      /** Демо-провайдер внутри сервиса: hold оставляет инвойс ISSUED до settle. */
      function demoProvider(): DemoPaymentProvider {
        const payments = app.get(PaymentOperationsService) as unknown as { provider: DemoPaymentProvider };
        return payments.provider;
      }

      it('устойчивый PENDING — не отказ: попытка PROCESSING, заказ PENDING_PAYMENT, same-key повтор реконсилирует без нового инвойса', async () => {
        const customer = await registerCustomer(app);
        const order = await checkoutOrder(app, customer, { paymentMethod: 'ONLINE' });
        const payment = await prisma.payment.findUniqueOrThrow({ where: { orderId: order.orderId } });
        demoProvider().holdInvoicesForClient(payment.id);
        const key = randomUUID();

        const first = await payOrder(order.orderId, customer, key).expect(201);
        expect(first.body.paymentStatus).toBe('PENDING');
        expect(first.body.status).toBe('PENDING_PAYMENT');
        expect(first.body.transactionRef).toMatch(/^INV-\d{6}$/);
        expect(first.body.message).toBeTruthy();
        expect(first.body.version).toBe(order.version);

        let current = await prisma.payment.findUniqueOrThrow({
          where: { id: payment.id },
          include: { attempts: true },
        });
        // Ни FAILED-финализации, ни PAYMENT_FAILED-перехода, ни события отказа.
        expect(current.status).toBe('PENDING');
        expect(current.paidAt).toBeNull();
        expect(current.transactionRef).toBeNull();
        expect(current.attempts).toHaveLength(1);
        expect(current.attempts[0]?.status).toBe('PROCESSING');
        expect(current.attempts[0]?.providerRef).toBe(first.body.transactionRef);
        expect(current.attempts[0]?.completedAt).toBeNull();
        expect((await getOrder(app, customer, order.orderId)).status).toBe('PENDING_PAYMENT');
        expect(
          await prisma.orderStatusHistory.count({ where: { orderId: order.orderId, toStatus: 'PAYMENT_FAILED' } }),
        ).toBe(0);
        expect(
          await prisma.outboxEvent.count({ where: { aggregateId: order.orderId, eventType: 'PaymentFailed' } }),
        ).toBe(0);

        // PENDING не кэширован как финальный ответ: same-key повтор заново
        // выполняет reconcile той же попытки с тем же provider key — тот же
        // инвойс, новых попыток нет, ответ идентичен.
        const again = await payOrder(order.orderId, customer, key).expect(201);
        expect(again.body).toEqual(first.body);
        current = await prisma.payment.findUniqueOrThrow({
          where: { id: payment.id },
          include: { attempts: true },
        });
        expect(current.status).toBe('PENDING');
        expect(current.attempts).toHaveLength(1);
        expect(current.attempts[0]?.status).toBe('PROCESSING');
      });

      it('после settle same-key reconcile доводит ту же попытку до PAID; терминальный ответ кэшируется', async () => {
        const customer = await registerCustomer(app);
        const order = await checkoutOrder(app, customer, { paymentMethod: 'ONLINE' });
        const payment = await prisma.payment.findUniqueOrThrow({ where: { orderId: order.orderId } });
        const provider = demoProvider();
        provider.holdInvoicesForClient(payment.id);
        const key = randomUUID();

        const pending = await payOrder(order.orderId, customer, key).expect(201);
        expect(pending.body.paymentStatus).toBe('PENDING');
        const invoiceRef = pending.body.transactionRef as string;

        // Эквайер завершил отложенное списание.
        provider.settleIssuedInvoice(invoiceRef);

        // Same-key reconcile: запись идемпотентности без ответа → takeover,
        // та же PROCESSING-попытка, тот же provider key → replay инвойса.
        const paid = await payOrder(order.orderId, customer, key).expect(201);
        expect(paid.body.paymentStatus).toBe('PAID');
        expect(paid.body.transactionRef).toBe(invoiceRef);
        expect(paid.body.status).toBe('PENDING_CONFIRMATION');

        // Терминальный ответ теперь кэширован: same-key replay идентичен.
        const replay = await payOrder(order.orderId, customer, key).expect(201);
        expect(replay.body).toEqual(paid.body);

        const current = await prisma.payment.findUniqueOrThrow({
          where: { id: payment.id },
          include: { attempts: true },
        });
        expect(current.status).toBe('PAID');
        expect(current.transactionRef).toBe(`${payment.id}:${invoiceRef}`);
        expect(current.attempts).toHaveLength(1);
        expect(current.attempts[0]?.status).toBe('SUCCEEDED');
        expect(current.attempts[0]?.providerRef).toBe(invoiceRef);
        expect((await getOrder(app, customer, order.orderId)).status).toBe('PENDING_CONFIRMATION');
      });

      it('reconcile новым ключом принимает застрявшую PROCESSING-попытку: тот же инвойс, одна попытка', async () => {
        const customer = await registerCustomer(app);
        const order = await checkoutOrder(app, customer, { paymentMethod: 'ONLINE' });
        const payment = await prisma.payment.findUniqueOrThrow({ where: { orderId: order.orderId } });
        const provider = demoProvider();
        provider.holdInvoicesForClient(payment.id);

        const pending = await payOrder(order.orderId, customer, randomUUID()).expect(201);
        expect(pending.body.paymentStatus).toBe('PENDING');
        provider.settleIssuedInvoice(pending.body.transactionRef as string);

        const paid = await payOrder(order.orderId, customer, randomUUID()).expect(201);
        expect(paid.body.paymentStatus).toBe('PAID');
        expect(paid.body.transactionRef).toBe(pending.body.transactionRef);

        const attempts = await prisma.paymentAttempt.findMany({ where: { paymentId: payment.id } });
        expect(attempts).toHaveLength(1);
        expect(attempts[0]?.status).toBe('SUCCEEDED');
        expect((await getOrder(app, customer, order.orderId)).status).toBe('PENDING_CONFIRMATION');
      });

      it('параллельные PENDING с разными ключами: одна попытка, один инвойс, оба ответа PENDING', async () => {
        const customer = await registerCustomer(app);
        const order = await checkoutOrder(app, customer, { paymentMethod: 'ONLINE' });
        const payment = await prisma.payment.findUniqueOrThrow({ where: { orderId: order.orderId } });
        const provider = demoProvider();
        provider.holdInvoicesForClient(payment.id);

        const [first, second] = await Promise.all([
          payOrder(order.orderId, customer, randomUUID()),
          payOrder(order.orderId, customer, randomUUID()),
        ]);

        // Оба запроса приняли одну PROCESSING-попытку: ответы идентичны.
        expect(first.status).toBe(201);
        expect(second.status).toBe(201);
        expect(first.body.paymentStatus).toBe('PENDING');
        expect(second.body).toEqual(first.body);

        const current = await prisma.payment.findUniqueOrThrow({
          where: { id: payment.id },
          include: { attempts: true },
        });
        expect(current.status).toBe('PENDING');
        expect(current.attempts).toHaveLength(1);
        expect(current.attempts[0]?.status).toBe('PROCESSING');
        expect((await getOrder(app, customer, order.orderId)).status).toBe('PENDING_PAYMENT');

        // После settle один reconcile доводит попытку до успеха — второй
        // попытки и второго инвойса так и не появилось.
        provider.settleIssuedInvoice(first.body.transactionRef as string);
        const paid = await payOrder(order.orderId, customer, randomUUID()).expect(201);
        expect(paid.body.paymentStatus).toBe('PAID');
        expect(paid.body.transactionRef).toBe(first.body.transactionRef);
        expect(await prisma.paymentAttempt.count({ where: { paymentId: payment.id } })).toBe(1);
      });

      it('PENDING → cancel → settle → same-key reconcile: Payment PAID, заказ остаётся CANCELLED, штатный refund доступен', async () => {
        const customer = await registerCustomer(app);
        const order = await checkoutOrder(app, customer, { paymentMethod: 'ONLINE' });
        const payment = await prisma.payment.findUniqueOrThrow({ where: { orderId: order.orderId } });
        const provider = demoProvider();
        provider.holdInvoicesForClient(payment.id);
        const key = randomUUID();

        const pending = await payOrder(order.orderId, customer, key).expect(201);
        expect(pending.body.paymentStatus).toBe('PENDING');
        const invoiceRef = pending.body.transactionRef as string;

        // Пока провайдер держит инвойс, покупатель отменяет заказ.
        await api(app)
          .post(`/api/orders/${order.orderId}/cancel`)
          .set('Authorization', `Bearer ${customer.token}`)
          .send({ reason: 'Передумал ждать оплату' })
          .expect(201);
        expect((await getOrder(app, customer, order.orderId)).status).toBe('CANCELLED');

        // Эквайер завершил списание ПОСЛЕ отмены: reconcile обязан
        // финализировать деньги той же попыткой и тем же инвойсом, не трогая
        // отменённый заказ.
        provider.settleIssuedInvoice(invoiceRef);
        const reconciled = await payOrder(order.orderId, customer, key).expect(201);
        expect(reconciled.body.paymentStatus).toBe('PAID');
        expect(reconciled.body.status).toBe('CANCELLED');
        expect(reconciled.body.transactionRef).toBe(invoiceRef);

        const current = await prisma.payment.findUniqueOrThrow({
          where: { id: payment.id },
          include: { attempts: true },
        });
        expect(current.status).toBe('PAID');
        expect(current.transactionRef).toBe(`${payment.id}:${invoiceRef}`);
        expect(current.attempts).toHaveLength(1);
        expect(current.attempts[0]?.status).toBe('SUCCEEDED');
        expect(current.attempts[0]?.providerRef).toBe(invoiceRef);
        const cancelledOrder = await getOrder(app, customer, order.orderId);
        expect(cancelledOrder.status).toBe('CANCELLED');
        expect(cancelledOrder.version).toBe(reconciled.body.version);
        // Отказа не было: ни PAYMENT_FAILED-перехода, ни события PaymentFailed.
        expect(
          await prisma.orderStatusHistory.count({ where: { orderId: order.orderId, toStatus: 'PAYMENT_FAILED' } }),
        ).toBe(0);
        expect(
          await prisma.outboxEvent.count({ where: { aggregateId: order.orderId, eventType: 'PaymentFailed' } }),
        ).toBe(0);

        // Открывается штатный возврат по отменённому оплаченному заказу.
        const refunded = await api(app)
          .post(`/api/admin/orders/${order.orderId}/refund`)
          .set('Authorization', `Bearer ${admin.token}`)
          .send({ idempotencyKey: randomUUID(), reason: 'Возврат после отмены оплаченного заказа' })
          .expect(201);
        expect(refunded.body.status).toBe('REFUNDED');
      });

      it('PENDING → cancel → settle → reconcile НОВЫМ ключом принимает ту же попытку и тот же инвойс', async () => {
        const customer = await registerCustomer(app);
        const order = await checkoutOrder(app, customer, { paymentMethod: 'ONLINE' });
        const payment = await prisma.payment.findUniqueOrThrow({ where: { orderId: order.orderId } });
        const provider = demoProvider();
        provider.holdInvoicesForClient(payment.id);

        const pending = await payOrder(order.orderId, customer, randomUUID()).expect(201);
        expect(pending.body.paymentStatus).toBe('PENDING');
        const invoiceRef = pending.body.transactionRef as string;

        await api(app)
          .post(`/api/orders/${order.orderId}/cancel`)
          .set('Authorization', `Bearer ${customer.token}`)
          .send({ reason: 'Отмена до завершения оплаты' })
          .expect(201);
        provider.settleIssuedInvoice(invoiceRef);

        const reconciled = await payOrder(order.orderId, customer, randomUUID()).expect(201);
        expect(reconciled.body.paymentStatus).toBe('PAID');
        expect(reconciled.body.status).toBe('CANCELLED');
        expect(reconciled.body.transactionRef).toBe(invoiceRef);

        const current = await prisma.payment.findUniqueOrThrow({
          where: { id: payment.id },
          include: { attempts: true },
        });
        expect(current.status).toBe('PAID');
        expect(current.attempts).toHaveLength(1);
        expect(current.attempts[0]?.status).toBe('SUCCEEDED');
        expect((await getOrder(app, customer, order.orderId)).status).toBe('CANCELLED');
      });

      it('PENDING → cancel без settle: reconcile остаётся PENDING, финансовый и заказной статусы не уходят в FAILED', async () => {
        const customer = await registerCustomer(app);
        const order = await checkoutOrder(app, customer, { paymentMethod: 'ONLINE' });
        const payment = await prisma.payment.findUniqueOrThrow({ where: { orderId: order.orderId } });
        demoProvider().holdInvoicesForClient(payment.id);
        const key = randomUUID();

        const pending = await payOrder(order.orderId, customer, key).expect(201);
        expect(pending.body.paymentStatus).toBe('PENDING');
        const invoiceRef = pending.body.transactionRef as string;

        await api(app)
          .post(`/api/orders/${order.orderId}/cancel`)
          .set('Authorization', `Bearer ${customer.token}`)
          .send({ reason: 'Отмена с необработанным платежом' })
          .expect(201);

        // Инвойс у провайдера всё ещё не settled: same-key и new-key повторы
        // реконсилируют ту же попытку и остаются PENDING.
        const again = await payOrder(order.orderId, customer, key).expect(201);
        expect(again.body.paymentStatus).toBe('PENDING');
        expect(again.body.status).toBe('CANCELLED');
        expect(again.body.transactionRef).toBe(invoiceRef);
        const otherKey = await payOrder(order.orderId, customer, randomUUID()).expect(201);
        expect(otherKey.body).toEqual(again.body);

        const current = await prisma.payment.findUniqueOrThrow({
          where: { id: payment.id },
          include: { attempts: true },
        });
        expect(current.status).toBe('PENDING');
        expect(current.paidAt).toBeNull();
        expect(current.attempts).toHaveLength(1);
        expect(current.attempts[0]?.status).toBe('PROCESSING');
        expect(current.attempts[0]?.providerRef).toBe(invoiceRef);
        expect((await getOrder(app, customer, order.orderId)).status).toBe('CANCELLED');
        expect(
          await prisma.orderStatusHistory.count({ where: { orderId: order.orderId, toStatus: 'PAYMENT_FAILED' } }),
        ).toBe(0);
        expect(
          await prisma.outboxEvent.count({ where: { aggregateId: order.orderId, eventType: 'PaymentFailed' } }),
        ).toBe(0);
      });
    });
  });

  describe('возвраты', () => {
    it('возврат активного (не отменённого) заказа отклоняется: 409, записей нет', async () => {
      const customer = await registerCustomer(app);
      const order = await checkoutOrder(app, customer, { paymentMethod: 'ONLINE' });
      await payOrder(order.orderId, customer, randomUUID()).expect(201);
      expect((await getOrder(app, customer, order.orderId)).status).toBe('PENDING_CONFIRMATION');

      const response = await api(app)
        .post(`/api/admin/orders/${order.orderId}/refund`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ idempotencyKey: randomUUID(), reason: 'Слишком ранний возврат' })
        .expect(409);
      expect(response.body.code).toBe('INVALID_ORDER_TRANSITION');
      expect(await prisma.refund.count({ where: { payment: { orderId: order.orderId } } })).toBe(0);
      const payment = await prisma.payment.findUniqueOrThrow({ where: { orderId: order.orderId } });
      expect(payment.status).toBe('PAID');
    });

    it('параллельные возвраты с разными ключами: один refund, нет REFUND_FAILED после успеха', async () => {
      const customer = await registerCustomer(app);
      const order = await checkoutOrder(app, customer, { paymentMethod: 'ONLINE' });
      await payOrder(order.orderId, customer, randomUUID()).expect(201);
      await api(app)
        .post(`/api/orders/${order.orderId}/cancel`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ reason: 'Отмена для возврата' })
        .expect(201);

      const refundRequest = (key: string) =>
        api(app)
          .post(`/api/admin/orders/${order.orderId}/refund`)
          .set('Authorization', `Bearer ${admin.token}`)
          .send({ idempotencyKey: key, reason: 'Параллельный возврат' });

      const [first, second] = await Promise.all([refundRequest(randomUUID()), refundRequest(randomUUID())]);
      const statuses = [first.status, second.status].sort();
      expect(statuses[1]).toBe(201);
      expect([201, 409]).toContain(statuses[0]);

      const payment = await prisma.payment.findUniqueOrThrow({
        where: { orderId: order.orderId },
        include: { refunds: true },
      });
      expect(payment.status).toBe('REFUNDED');
      // Одна запись возврата (созданная отменой и принятая запросами), успешная.
      expect(payment.refunds).toHaveLength(1);
      expect(payment.refunds[0]?.status).toBe('SUCCEEDED');
      expect(payment.refunds[0]?.providerRef).toMatch(/^rvsl_\d{8}$/);
    });

    it('same-key replay возврата: идентичный ответ, новых записей нет', async () => {
      const customer = await registerCustomer(app);
      const order = await checkoutOrder(app, customer, { paymentMethod: 'ONLINE' });
      await payOrder(order.orderId, customer, randomUUID()).expect(201);
      await api(app)
        .post(`/api/orders/${order.orderId}/cancel`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ reason: 'Отмена для возврата' })
        .expect(201);
      const key = randomUUID();
      const refundRequest = () =>
        api(app)
          .post(`/api/admin/orders/${order.orderId}/refund`)
          .set('Authorization', `Bearer ${admin.token}`)
          .send({ idempotencyKey: key, reason: 'Возврат по отмене' });

      const first = await refundRequest().expect(201);
      const replay = await refundRequest().expect(201);
      expect(replay.body).toEqual(first.body);
      expect(await prisma.refund.count({ where: { payment: { orderId: order.orderId } } })).toBe(1);
    });
  });

  describe('отложенная оплата', () => {
    it('same-key повтор сбора оплаты: идентичный ответ без дубликата попытки', async () => {
      const customer = await registerCustomer(app);
      const order = await checkoutOrder(app, customer, { paymentMethod: 'ON_RECEIPT' });
      await confirmByAdmin(order.orderId);
      await driveKitchenToReady(order.orderId);
      const key = randomUUID();

      const collect = () =>
        api(app)
          .post(`/api/orders/${order.orderId}/collect-payment`)
          .set('Authorization', `Bearer ${admin.token}`)
          .send({ idempotencyKey: key });

      const first = await collect().expect(201);
      const replay = await collect().expect(201);
      expect(replay.body).toEqual(first.body);
      expect(first.body.paymentStatus).toBe('PAID');
      expect(
        await prisma.paymentAttempt.count({ where: { payment: { orderId: order.orderId } } }),
      ).toBe(1);
    });

    it('параллельный сбор с разными ключами: ровно одна попытка, один PAID', async () => {
      const customer = await registerCustomer(app);
      const order = await checkoutOrder(app, customer, { paymentMethod: 'ON_RECEIPT' });
      await confirmByAdmin(order.orderId);
      await driveKitchenToReady(order.orderId);

      const collect = (key: string) =>
        api(app)
          .post(`/api/orders/${order.orderId}/collect-payment`)
          .set('Authorization', `Bearer ${admin.token}`)
          .send({ idempotencyKey: key });

      const [first, second] = await Promise.all([collect(randomUUID()), collect(randomUUID())]);
      const statuses = [first.status, second.status].sort();
      expect(statuses).toEqual([201, 409]);

      const payment = await prisma.payment.findUniqueOrThrow({
        where: { orderId: order.orderId },
        include: { attempts: true },
      });
      expect(payment.status).toBe('PAID');
      expect(payment.attempts).toHaveLength(1);
      expect(payment.attempts[0]?.status).toBe('SUCCEEDED');
    });

    it('неуспешный сбор не помечает заказ оплаченным; повтор новым ключом успешен', async () => {
      const customer = await registerCustomer(app);
      const order = await checkoutOrder(app, customer, { paymentMethod: 'ON_RECEIPT' });
      await confirmByAdmin(order.orderId);
      await driveKitchenToReady(order.orderId);

      const failed = await api(app)
        .post(`/api/orders/${order.orderId}/collect-payment`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ idempotencyKey: randomUUID(), simulateFailure: true })
        .expect(201);
      expect(failed.body.paymentStatus).toBe('FAILED');
      const payment = await prisma.payment.findUniqueOrThrow({ where: { orderId: order.orderId } });
      expect(payment.status).toBe('FAILED');
      expect(payment.paidAt).toBeNull();

      const retried = await api(app)
        .post(`/api/orders/${order.orderId}/collect-payment`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ idempotencyKey: randomUUID() })
        .expect(201);
      expect(retried.body.paymentStatus).toBe('PAID');
      const paymentWithAttempts = await prisma.payment.findUniqueOrThrow({
        where: { orderId: order.orderId },
        include: { attempts: { orderBy: { attemptNo: 'asc' } } },
      });
      expect(paymentWithAttempts.attempts.map((attempt) => attempt.status)).toEqual(['FAILED', 'SUCCEEDED']);
    });
  });
});
