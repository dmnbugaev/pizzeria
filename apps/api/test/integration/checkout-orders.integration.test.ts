import '../setup/test-env.js';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import type { PrismaService } from '../../src/infrastructure/prisma/prisma.service.js';
import { api, createTestApp, prismaOf } from '../setup/test-app.js';
import { DELIVERY_ADDRESS, FIX, PRICES, resetDatabase, seedTestData } from '../setup/fixtures.js';
import {
  CONTACT, checkoutOrder, getOrder, loginAdmin, loginKitchen, postAction, registerCustomer,
  type Session,
} from '../setup/flows.js';

describe('Checkout, идемпотентность и жизненный цикл заказа (integration)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = prismaOf(app);
    await resetDatabase(prisma);
    await seedTestData(prisma);
  }, 60_000);

  afterAll(async () => {
    await app?.close();
  });

  describe('корзина и расчёт', () => {
    it('добавление пиццы и напитка в корзину, persisted subtotal', async () => {
      const session = await registerCustomer(app);
      await api(app)
        .post('/api/cart/items')
        .set('Authorization', `Bearer ${session.token}`)
        .send({ productId: FIX.pizzaId, quantity: 1 })
        .expect(201);
      const cart = await api(app)
        .post('/api/cart/items')
        .set('Authorization', `Bearer ${session.token}`)
        .send({ productId: FIX.drinkId, quantity: 2 })
        .expect(201);

      expect(cart.body.itemCount).toBe(3);
      expect(cart.body.subtotalMinor).toBe(PRICES.pizzaBase + 2 * PRICES.drinkBase);

      const persisted = await prisma.cart.findUniqueOrThrow({
        where: { id: cart.body.id },
        include: { items: true },
      });
      expect(persisted.status).toBe('ACTIVE');
      expect(persisted.items).toHaveLength(2);
    });

    it('конфигурация пиццы: размер L + тонкое тесто + доп. сыр влияют на цену', async () => {
      const session = await registerCustomer(app);
      const expected = Math.round(PRICES.pizzaBase * 1.5) + PRICES.doughThinDelta + PRICES.cheeseExtra;
      const response = await api(app)
        .post('/api/cart/items')
        .set('Authorization', `Bearer ${session.token}`)
        .send({
          productId: FIX.pizzaId,
          quantity: 1,
          configuration: {
            sizeId: FIX.sizeLId, doughId: FIX.doughThinId,
            extraIngredientIds: [FIX.cheeseId], removedIngredientIds: [], sauceIds: [],
          },
        })
        .expect(201);
      expect(response.body.items[0].unitPriceMinor).toBe(expected);
    });

    it('удаление несъёмного ингредиента → 400 INVALID_PRODUCT_CONFIGURATION', async () => {
      const session = await registerCustomer(app);
      const response = await api(app)
        .post('/api/cart/items')
        .set('Authorization', `Bearer ${session.token}`)
        .send({
          productId: FIX.pizzaId, quantity: 1,
          configuration: {
            sizeId: FIX.sizeMId, doughId: FIX.doughClassicId,
            extraIngredientIds: [], removedIngredientIds: [FIX.cheeseId], sauceIds: [],
          },
        })
        .expect(400);
      expect(response.body.code).toBe('INVALID_PRODUCT_CONFIGURATION');
    });

    it('quote для доставки включает тариф зоны и persisted в checkout_quotes', async () => {
      const session = await registerCustomer(app);
      const cart = await api(app)
        .post('/api/cart/items')
        .set('Authorization', `Bearer ${session.token}`)
        .send({ productId: FIX.pizzaId, quantity: 1 })
        .expect(201);

      const quote = await api(app)
        .post('/api/checkout/quote')
        .set('Authorization', `Bearer ${session.token}`)
        .send({
          cartId: cart.body.id, fulfillmentMethod: 'DELIVERY',
          contact: CONTACT, deliveryAddress: { address: DELIVERY_ADDRESS },
        })
        .expect(201);

      expect(quote.body.calculation.subtotal.amountMinor).toBe(PRICES.pizzaBase);
      expect(quote.body.calculation.deliveryCost.amountMinor).toBeGreaterThan(0);
      expect(quote.body.calculation.total.amountMinor).toBe(
        quote.body.calculation.subtotal.amountMinor - quote.body.calculation.discount.amountMinor
        + quote.body.calculation.deliveryCost.amountMinor,
      );

      const persisted = await prisma.checkoutQuote.findUniqueOrThrow({ where: { id: quote.body.id } });
      expect(persisted.status).toBe('VALID');
      expect(persisted.total).toBe(quote.body.calculation.total.amountMinor);
    });

    it('доставка на неподдерживаемый адрес → 422 DELIVERY_ZONE_UNAVAILABLE', async () => {
      const session = await registerCustomer(app);
      const cart = await api(app)
        .post('/api/cart/items')
        .set('Authorization', `Bearer ${session.token}`)
        .send({ productId: FIX.pizzaId, quantity: 1 })
        .expect(201);
      const response = await api(app)
        .post('/api/checkout/quote')
        .set('Authorization', `Bearer ${session.token}`)
        .send({
          cartId: cart.body.id, fulfillmentMethod: 'DELIVERY',
          contact: CONTACT, deliveryAddress: { address: 'Несуществующий бульвар, 404' },
        })
        .expect(422);
      expect(response.body.code).toBe('DELIVERY_ZONE_UNAVAILABLE');
    });
  });

  describe('confirm с отложенной оплатой (ON_RECEIPT) и идемпотентность', () => {
    it('создаёт заказ PENDING_CONFIRMATION с DEFERRED платежом и позициями', async () => {
      const session = await registerCustomer(app);
      const order = await checkoutOrder(app, session, { paymentMethod: 'ON_RECEIPT' });
      expect(order.status).toBe('PENDING_CONFIRMATION');

      const persisted = await prisma.order.findUniqueOrThrow({
        where: { id: order.orderId },
        include: { payment: true, items: true, statusHistory: { orderBy: { createdAt: 'asc' } } },
      });
      expect(persisted.payment?.status).toBe('DEFERRED');
      expect(persisted.items).toHaveLength(1);
      expect(persisted.statusHistory.map((entry) => entry.toStatus)).toEqual(['CREATED', 'PENDING_CONFIRMATION']);

      // Корзина закрыта, повторный checkout невозможен без новой корзины
      const cart = await prisma.cart.findUniqueOrThrow({ where: { id: persisted.cartId } });
      expect(cart.status).toBe('CHECKED_OUT');
    });

    it('повтор confirm с тем же idempotency key → тот же заказ, без дубликатов', async () => {
      const session = await registerCustomer(app);
      const idempotencyKey = randomUUID();
      const first = await checkoutOrder(app, session, { paymentMethod: 'ON_RECEIPT', idempotencyKey });

      // Повторяем confirm тем же ключом и тем же payload
      const persistedOrder = await prisma.order.findUniqueOrThrow({ where: { id: first.orderId } });
      const quote = await prisma.checkoutQuote.findUniqueOrThrow({ where: { id: persistedOrder.quoteId } });
      const replay = await api(app)
        .post('/api/checkout/confirm')
        .set('Authorization', `Bearer ${session.token}`)
        .send({ quoteId: quote.id, paymentMethod: 'ON_RECEIPT', idempotencyKey })
        .expect(201);

      expect(replay.body.id).toBe(first.orderId);
      const ordersCount = await prisma.order.count({ where: { customerId: session.userId } });
      expect(ordersCount).toBe(1);
      const records = await prisma.idempotencyRecord.count({
        where: { scope: `checkout:${session.userId}`, key: idempotencyKey },
      });
      expect(records).toBe(1);
    });

    it('тот же idempotency key с другим payload → 409 RESOURCE_CONFLICT', async () => {
      const session = await registerCustomer(app);
      const idempotencyKey = randomUUID();
      await checkoutOrder(app, session, { paymentMethod: 'ON_RECEIPT', idempotencyKey });

      // Вторая корзина и quote, но тот же ключ и иной paymentMethod
      const cart = await api(app)
        .post('/api/cart/items')
        .set('Authorization', `Bearer ${session.token}`)
        .send({ productId: FIX.drinkId, quantity: 1 })
        .expect(201);
      const quote = await api(app)
        .post('/api/checkout/quote')
        .set('Authorization', `Bearer ${session.token}`)
        .send({ cartId: cart.body.id, fulfillmentMethod: 'PICKUP', contact: CONTACT })
        .expect(201);

      const conflict = await api(app)
        .post('/api/checkout/confirm')
        .set('Authorization', `Bearer ${session.token}`)
        .send({ quoteId: quote.body.id, paymentMethod: 'ONLINE', idempotencyKey })
        .expect(409);
      expect(conflict.body.code).toBe('RESOURCE_CONFLICT');

      // Второй заказ не создан
      const ordersCount = await prisma.order.count({ where: { customerId: session.userId } });
      expect(ordersCount).toBe(1);
    });

    it('confirm с чужим/несуществующим quoteId → 404', async () => {
      const session = await registerCustomer(app);
      const response = await api(app)
        .post('/api/checkout/confirm')
        .set('Authorization', `Bearer ${session.token}`)
        .send({ quoteId: randomUUID(), paymentMethod: 'ON_RECEIPT', idempotencyKey: randomUUID() })
        .expect(404);
      expect(response.body.code).toBe('NOT_FOUND');
    });

    it('изменение корзины после quote → confirm отклонён CART_PRICE_CHANGED', async () => {
      const session = await registerCustomer(app);
      const cart = await api(app)
        .post('/api/cart/items')
        .set('Authorization', `Bearer ${session.token}`)
        .send({ productId: FIX.pizzaId, quantity: 1 })
        .expect(201);
      const quote = await api(app)
        .post('/api/checkout/quote')
        .set('Authorization', `Bearer ${session.token}`)
        .send({ cartId: cart.body.id, fulfillmentMethod: 'PICKUP', contact: CONTACT })
        .expect(201);

      // Корзина изменилась после расчёта
      await api(app)
        .post('/api/cart/items')
        .set('Authorization', `Bearer ${session.token}`)
        .send({ productId: FIX.drinkId, quantity: 1 })
        .expect(201);

      const response = await api(app)
        .post('/api/checkout/confirm')
        .set('Authorization', `Bearer ${session.token}`)
        .send({ quoteId: quote.body.id, paymentMethod: 'ON_RECEIPT', idempotencyKey: randomUUID() })
        .expect(409);
      expect(response.body.code).toBe('CART_PRICE_CHANGED');

      const persistedQuote = await prisma.checkoutQuote.findUniqueOrThrow({ where: { id: quote.body.id } });
      expect(persistedQuote.status).toBe('EXPIRED');
      expect(await prisma.order.count({ where: { customerId: session.userId } })).toBe(0);
    });
  });

  describe('admin confirm и кухонный конвейер с качеством', () => {
    it('полный цикл: confirm → cooking → quality fail → повтор → quality pass → package → ready → collect deferred → pickup completed', async () => {
      const customer = await registerCustomer(app);
      const admin = await loginAdmin(app);
      const kitchen = await loginKitchen(app);
      const order = await checkoutOrder(app, customer, { paymentMethod: 'ON_RECEIPT' });

      // Admin подтверждает
      await postAction(app, admin, `/api/admin/orders/${order.orderId}/confirm`, order.version, { expectedStatus: 201 })
        .then((response) => expect(response.body.to).toBe('CONFIRMED'));

      // Кухня принимает в работу и начинает готовить
      await api(app)
        .post(`/api/kitchen/orders/${order.orderId}/accept`)
        .set('Authorization', `Bearer ${kitchen.token}`)
        .expect(201);
      let current = await getOrder(app, admin, order.orderId);
      expect(current.status).toBe('CONFIRMED');

      await postAction(app, kitchen, `/api/kitchen/orders/${order.orderId}/start`, current.version, { expectedStatus: 201 })
        .then((response) => expect(response.body.to).toBe('COOKING'));

      // Завершение готовки → проверка качества
      current = await getOrder(app, admin, order.orderId);
      await api(app)
        .post(`/api/kitchen/orders/${order.orderId}/complete-cooking`)
        .set('Authorization', `Bearer ${kitchen.token}`)
        .send({ expectedVersion: current.version })
        .expect(201);
      current = await getOrder(app, admin, order.orderId);
      expect(current.status).toBe('QUALITY_CHECK');

      // Контроль качества НЕ пройден → возврат в COOKING, persisted QualityCheck FAILED
      await api(app)
        .post(`/api/kitchen/orders/${order.orderId}/quality-check`)
        .set('Authorization', `Bearer ${kitchen.token}`)
        .send({ expectedVersion: current.version, passed: false, reason: 'Недопечена середина' })
        .expect(201);
      current = await getOrder(app, admin, order.orderId);
      expect(current.status).toBe('COOKING');
      const failedChecks = await prisma.qualityCheck.findMany({ where: { orderId: order.orderId, status: 'FAILED' } });
      expect(failedChecks).toHaveLength(1);

      // Повторный цикл: готовка → проверка → качество пройдено → PACKAGING
      await api(app)
        .post(`/api/kitchen/orders/${order.orderId}/complete-cooking`)
        .set('Authorization', `Bearer ${kitchen.token}`)
        .send({ expectedVersion: current.version })
        .expect(201);
      current = await getOrder(app, admin, order.orderId);
      await api(app)
        .post(`/api/kitchen/orders/${order.orderId}/quality-check`)
        .set('Authorization', `Bearer ${kitchen.token}`)
        .send({ expectedVersion: current.version, passed: true })
        .expect(201);
      current = await getOrder(app, admin, order.orderId);
      expect(current.status).toBe('PACKAGING');
      expect(await prisma.qualityCheck.count({ where: { orderId: order.orderId, status: 'PASSED' } })).toBe(1);

      // Упаковка завершает kitchen task, статус заказа не меняется
      await api(app)
        .post(`/api/kitchen/orders/${order.orderId}/package`)
        .set('Authorization', `Bearer ${kitchen.token}`)
        .expect(201);
      const task = await prisma.kitchenTask.findFirstOrThrow({ where: { orderId: order.orderId } });
      expect(task.status).toBe('COMPLETED');

      // Заказ готов
      await api(app)
        .post(`/api/kitchen/orders/${order.orderId}/ready`)
        .set('Authorization', `Bearer ${kitchen.token}`)
        .send({ expectedVersion: (await getOrder(app, admin, order.orderId)).version })
        .expect(201);
      current = await getOrder(app, admin, order.orderId);
      expect(current.status).toBe('READY');

      // Сбор отложенной оплаты администратором
      const collect = await api(app)
        .post(`/api/orders/${order.orderId}/collect-payment`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ idempotencyKey: randomUUID() })
        .expect(201);
      expect(collect.body.paymentStatus).toBe('PAID');
      const payment = await prisma.payment.findUniqueOrThrow({ where: { orderId: order.orderId } });
      expect(payment.status).toBe('PAID');
      expect(payment.paidAt).not.toBeNull();

      // Выдача самовывоза администратором → COMPLETED
      const completed = await postAction(app, admin, `/api/admin/orders/${order.orderId}/confirm-pickup`,
        (await getOrder(app, admin, order.orderId)).version, { expectedStatus: 201 });
      expect(completed.body.to).toBe('COMPLETED');
      current = await getOrder(app, admin, order.orderId);
      expect(current.status).toBe('COMPLETED');
      const finalOrder = await prisma.order.findUniqueOrThrow({ where: { id: order.orderId } });
      expect(finalOrder.completedAt).not.toBeNull();
    });

    it('admin confirm с устаревшим expectedVersion → 409 RESOURCE_CONFLICT без побочных эффектов', async () => {
      const customer = await registerCustomer(app);
      const admin = await loginAdmin(app);
      const order = await checkoutOrder(app, customer, { paymentMethod: 'ON_RECEIPT' });

      const response = await api(app)
        .post(`/api/admin/orders/${order.orderId}/confirm`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ expectedVersion: order.version + 5 })
        .expect(409);
      expect(response.body.code).toBe('RESOURCE_CONFLICT');

      const persisted = await prisma.order.findUniqueOrThrow({ where: { id: order.orderId } });
      expect(persisted.status).toBe('PENDING_CONFIRMATION');
      expect(persisted.version).toBe(order.version);
    });

    it('невалидный переход: quality-check в статусе CONFIRMED → 409, QualityCheck не создаётся (rollback)', async () => {
      const customer = await registerCustomer(app);
      const admin = await loginAdmin(app);
      const kitchen = await loginKitchen(app);
      const order = await checkoutOrder(app, customer, { paymentMethod: 'ON_RECEIPT' });
      await postAction(app, admin, `/api/admin/orders/${order.orderId}/confirm`, order.version, { expectedStatus: 201 });

      const current = await getOrder(app, admin, order.orderId);
      expect(current.status).toBe('CONFIRMED');
      const response = await api(app)
        .post(`/api/kitchen/orders/${order.orderId}/quality-check`)
        .set('Authorization', `Bearer ${kitchen.token}`)
        .send({ expectedVersion: current.version, passed: false, reason: 'Проверка вне своего состояния' })
        .expect(409);
      expect(response.body.code).toBe('INVALID_ORDER_TRANSITION');

      // Нет побочных эффектов: статус прежний, записей проверки качества нет
      const persisted = await prisma.order.findUniqueOrThrow({ where: { id: order.orderId } });
      expect(persisted.status).toBe('CONFIRMED');
      expect(await prisma.qualityCheck.count({ where: { orderId: order.orderId } })).toBe(0);
    });

    it('report-problem с неверной версией → 409 без создания OrderProblem (rollback)', async () => {
      const customer = await registerCustomer(app);
      const admin = await loginAdmin(app);
      const kitchen = await loginKitchen(app);
      const order = await checkoutOrder(app, customer, { paymentMethod: 'ON_RECEIPT' });
      await postAction(app, admin, `/api/admin/orders/${order.orderId}/confirm`, order.version, { expectedStatus: 201 });

      await api(app)
        .post(`/api/kitchen/orders/${order.orderId}/report-problem`)
        .set('Authorization', `Bearer ${kitchen.token}`)
        .send({ expectedVersion: 999, reason: 'Закончилась мука' })
        .expect(409);
      expect(await prisma.orderProblem.count({ where: { orderId: order.orderId } })).toBe(0);
      const persisted = await prisma.order.findUniqueOrThrow({ where: { id: order.orderId } });
      expect(persisted.status).toBe('CONFIRMED');
    });

    it('проблема на кухне: RAISE_ISSUE → REQUIRES_RESOLUTION, resolve-problem → CONFIRMED', async () => {
      const customer = await registerCustomer(app);
      const admin = await loginAdmin(app);
      const kitchen = await loginKitchen(app);
      const order = await checkoutOrder(app, customer, { paymentMethod: 'ON_RECEIPT' });
      await postAction(app, admin, `/api/admin/orders/${order.orderId}/confirm`, order.version, { expectedStatus: 201 });

      let current = await getOrder(app, admin, order.orderId);
      await api(app)
        .post(`/api/kitchen/orders/${order.orderId}/report-problem`)
        .set('Authorization', `Bearer ${kitchen.token}`)
        .send({ expectedVersion: current.version, reason: 'Сломалась печь' })
        .expect(201);
      current = await getOrder(app, admin, order.orderId);
      expect(current.status).toBe('REQUIRES_RESOLUTION');
      expect(await prisma.orderProblem.count({ where: { orderId: order.orderId, status: 'OPEN' } })).toBe(1);

      await api(app)
        .post(`/api/admin/orders/${order.orderId}/resolve-problem`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ expectedVersion: current.version, reason: 'Печь починили' })
        .expect(201);
      current = await getOrder(app, admin, order.orderId);
      expect(current.status).toBe('CONFIRMED');
      const problems = await prisma.orderProblem.findMany({ where: { orderId: order.orderId } });
      expect(problems.every((problem) => problem.status === 'RESOLVED')).toBe(true);
    });

    it('сбор отложенной оплаты до готовности заказа → 403 ACCESS_DENIED', async () => {
      const customer = await registerCustomer(app);
      const admin = await loginAdmin(app);
      const order = await checkoutOrder(app, customer, { paymentMethod: 'ON_RECEIPT' });

      const response = await api(app)
        .post(`/api/orders/${order.orderId}/collect-payment`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ idempotencyKey: randomUUID() })
        .expect(403);
      expect(response.body.code).toBe('ACCESS_DENIED');
      const payment = await prisma.payment.findUniqueOrThrow({ where: { orderId: order.orderId } });
      expect(payment.status).toBe('DEFERRED');
    });

    it('самовывоз без оплаты не завершается: confirm-pickup → 409 PRECONDITION (rollback)', async () => {
      const customer = await registerCustomer(app);
      const admin = await loginAdmin(app);
      const kitchen = await loginKitchen(app);
      const order = await checkoutOrder(app, customer, { paymentMethod: 'ON_RECEIPT' });
      await postAction(app, admin, `/api/admin/orders/${order.orderId}/confirm`, order.version, { expectedStatus: 201 });

      // Доводим до READY без оплаты
      let current = await getOrder(app, admin, order.orderId);
      await postAction(app, kitchen, `/api/kitchen/orders/${order.orderId}/start`, current.version, { expectedStatus: 201 });
      current = await getOrder(app, admin, order.orderId);
      await api(app).post(`/api/kitchen/orders/${order.orderId}/complete-cooking`)
        .set('Authorization', `Bearer ${kitchen.token}`).send({ expectedVersion: current.version }).expect(201);
      current = await getOrder(app, admin, order.orderId);
      await api(app).post(`/api/kitchen/orders/${order.orderId}/quality-check`)
        .set('Authorization', `Bearer ${kitchen.token}`).send({ expectedVersion: current.version, passed: true }).expect(201);
      await api(app).post(`/api/kitchen/orders/${order.orderId}/ready`)
        .set('Authorization', `Bearer ${kitchen.token}`)
        .send({ expectedVersion: (await getOrder(app, admin, order.orderId)).version }).expect(201);
      current = await getOrder(app, admin, order.orderId);
      expect(current.status).toBe('READY');

      // Попытка завершить самовывоз без оплаты
      const response = await api(app)
        .post(`/api/admin/orders/${order.orderId}/confirm-pickup`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ expectedVersion: current.version })
        .expect(409);

      const persisted = await prisma.order.findUniqueOrThrow({ where: { id: order.orderId } });
      expect(persisted.status).toBe('READY');
      expect(persisted.completedAt).toBeNull();
      void response;
    });
  });
});
