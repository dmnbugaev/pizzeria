import '../setup/test-env.js';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import type { PrismaService } from '../../src/infrastructure/prisma/prisma.service.js';
import { api, createTestApp, prismaOf } from '../setup/test-app.js';
import { DELIVERY_ADDRESS, FIX, PRICES, resetDatabase, seedTestData } from '../setup/fixtures.js';
import { checkoutOrder, registerCustomer, type Session } from '../setup/flows.js';

describe('Auth и каталог (integration)', () => {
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

  describe('регистрация / вход / me', () => {
    it('регистрирует покупателя, возвращает access token и профиль без пароля', async () => {
      const email = `it-auth-${randomUUID()}@anime-pizza.test`;
      const response = await api(app)
        .post('/api/auth/register')
        .send({ email, password: 'Sup3r-Secret-Pass!', name: 'Иван Тестов', phone: '+79161112233' })
        .expect(201);

      expect(response.body.accessToken).toEqual(expect.any(String));
      expect(response.body.accessToken.length).toBeGreaterThan(20);
      expect(response.body.user).toMatchObject({ email, name: 'Иван Тестов', role: 'CUSTOMER' });
      expect(response.body.user).not.toHaveProperty('passwordHash');
      expect(response.body).not.toHaveProperty('refreshToken');
      // refresh-токен приходит только в httpOnly cookie
      const cookies = response.headers['set-cookie'] as unknown as string[];
      expect(cookies?.some((cookie) => cookie.startsWith('anime_pizza_refresh=') && cookie.includes('HttpOnly'))).toBe(true);

      const persisted = await prisma.user.findUnique({ where: { email } });
      expect(persisted).not.toBeNull();
      expect(persisted?.role).toBe('CUSTOMER');
      expect(persisted?.passwordHash).not.toContain('Sup3r-Secret-Pass!');
    });

    it('дублирующая регистрация email → 409 RESOURCE_CONFLICT', async () => {
      const email = `it-auth-dup-${randomUUID()}@anime-pizza.test`;
      const payload = { email, password: 'Sup3r-Secret-Pass!', name: 'Иван Тестов', phone: '+79161112233' };
      await api(app).post('/api/auth/register').send(payload).expect(201);
      const duplicate = await api(app).post('/api/auth/register').send(payload).expect(409);
      expect(duplicate.body.code).toBe('RESOURCE_CONFLICT');
    });

    it('вход с корректными учётными данными → 200 и токен', async () => {
      const email = `it-auth-login-${randomUUID()}@anime-pizza.test`;
      await api(app)
        .post('/api/auth/register')
        .send({ email, password: 'Sup3r-Secret-Pass!', name: 'Иван Тестов', phone: '+79161112233' })
        .expect(201);

      const login = await api(app).post('/api/auth/login').send({ email, password: 'Sup3r-Secret-Pass!' }).expect(200);
      expect(login.body.accessToken).toEqual(expect.any(String));
      expect(login.body.user.email).toBe(email);
    });

    it('вход с неверным паролем → 401 без утечки деталей', async () => {
      const email = `it-auth-wrong-${randomUUID()}@anime-pizza.test`;
      await api(app)
        .post('/api/auth/register')
        .send({ email, password: 'Sup3r-Secret-Pass!', name: 'Иван Тестов', phone: '+79161112233' })
        .expect(201);

      const wrong = await api(app).post('/api/auth/login').send({ email, password: 'Wrong-Password-1' }).expect(401);
      expect(wrong.body.code).toBe('UNAUTHORIZED');
      expect(wrong.body).not.toHaveProperty('accessToken');
    });

    it('вход несуществующего пользователя → 401', async () => {
      const response = await api(app)
        .post('/api/auth/login')
        .send({ email: `ghost-${randomUUID()}@anime-pizza.test`, password: 'Whatever-Pass-1' })
        .expect(401);
      expect(response.body.code).toBe('UNAUTHORIZED');
    });

    it('GET /auth/me с токеном → профиль; без токена → 401', async () => {
      const session: Session = await registerCustomer(app);
      const me = await api(app).get('/api/auth/me').set('Authorization', `Bearer ${session.token}`).expect(200);
      expect(me.body.id).toBe(session.userId);
      expect(me.body.role).toBe('CUSTOMER');

      const anonymous = await api(app).get('/api/auth/me').expect(401);
      expect(anonymous.body.code).toBe('UNAUTHORIZED');
    });

    it('валидация регистрации: короткий пароль и кривой телефон → 400 VALIDATION_FAILED', async () => {
      const response = await api(app)
        .post('/api/auth/register')
        .send({ email: `it-bad-${randomUUID()}@anime-pizza.test`, password: 'short', name: 'Иван Тестов', phone: '123' })
        .expect(400);
      expect(response.body.code).toBe('VALIDATION_FAILED');
      expect(response.body.details).toHaveProperty('password');
      expect(response.body.details).toHaveProperty('phone');
    });
  });

  describe('каталог на реальных persisted данных', () => {
    it('список товаров содержит посеянную пиццу и напиток', async () => {
      const response = await api(app).get('/api/products').expect(200);
      const items = (response.body.items ?? response.body) as Array<{ id: string; sku: string }>;
      const ids = items.map((item) => item.id);
      expect(ids).toContain(FIX.pizzaId);
      expect(ids).toContain(FIX.drinkId);
    });

    it('фильтр по kind=PIZZA возвращает только пиццы', async () => {
      const response = await api(app).get('/api/products?kind=PIZZA').expect(200);
      const items = (response.body.items ?? response.body) as Array<{ kind: string }>;
      expect(items.length).toBeGreaterThan(0);
      expect(items.every((item) => item.kind === 'PIZZA')).toBe(true);
    });

    it('карточка товара по id совпадает с persisted данными', async () => {
      const response = await api(app).get(`/api/products/${FIX.pizzaId}`).expect(200);
      expect(response.body).toMatchObject({
        id: FIX.pizzaId, sku: 'IT-PIZZA-1', name: 'IT Маргарита', kind: 'PIZZA',
      });
      const persisted = await prisma.product.findUniqueOrThrow({ where: { id: FIX.pizzaId } });
      expect(response.body.basePrice?.amountMinor ?? response.body.basePriceMinor ?? response.body.priceMinor).toBe(persisted.basePrice);
    });

    it('несуществующий товар → 404', async () => {
      await api(app).get(`/api/products/${randomUUID()}`).expect(404);
    });

    it('категории, ингредиенты и опции пиццы отдают persisted справочники', async () => {
      const categories = await api(app).get('/api/categories').expect(200);
      expect(JSON.stringify(categories.body)).toContain('IT Пицца');

      const ingredients = await api(app).get('/api/ingredients').expect(200);
      expect(JSON.stringify(ingredients.body)).toContain('IT Двойной сыр');

      const options = await api(app).get('/api/pizza-options').expect(200);
      const serialized = JSON.stringify(options.body);
      expect(serialized).toContain('IT 30 см');
      expect(serialized).toContain('IT Классическое');
    });
  });

  describe('авторизация и изоляция заказов', () => {
    it('покупатель не может вызвать admin-эндпоинт → 403', async () => {
      const customer = await registerCustomer(app);
      const order = await checkoutOrder(app, customer, { paymentMethod: 'ON_RECEIPT' });

      const response = await api(app)
        .post(`/api/admin/orders/${order.orderId}/confirm`)
        .set('Authorization', `Bearer ${customer.token}`)
        .send({ expectedVersion: order.version })
        .expect(403);
      expect(['ACCESS_DENIED', 'HTTP_ERROR']).toContain(response.body.code);

      // Статус заказа не изменился
      const persisted = await prisma.order.findUniqueOrThrow({ where: { id: order.orderId } });
      expect(persisted.status).toBe('PENDING_CONFIRMATION');
    });

    it('покупатель не видит чужой заказ → 404, список заказов изолирован', async () => {
      const alice = await registerCustomer(app);
      const bob = await registerCustomer(app);
      const aliceOrder = await checkoutOrder(app, alice, { paymentMethod: 'ON_RECEIPT' });

      const foreign = await api(app)
        .get(`/api/orders/${aliceOrder.orderId}`)
        .set('Authorization', `Bearer ${bob.token}`)
        .expect(404);
      expect(foreign.body.code).toBe('NOT_FOUND');

      const bobList = await api(app).get('/api/orders').set('Authorization', `Bearer ${bob.token}`).expect(200);
      const bobIds = (bobList.body.items as Array<{ id: string }>).map((item) => item.id);
      expect(bobIds).not.toContain(aliceOrder.orderId);

      // Владелец видит свой заказ
      await api(app).get(`/api/orders/${aliceOrder.orderId}`).set('Authorization', `Bearer ${alice.token}`).expect(200);
    });

    it('покупатель не может выполнять kitchen-операции → 403', async () => {
      const customer = await registerCustomer(app);
      const order = await checkoutOrder(app, customer, { paymentMethod: 'ON_RECEIPT' });
      await api(app)
        .post(`/api/kitchen/orders/${order.orderId}/start`)
        .set('Authorization', `Bearer ${customer.token}`)
        .send({ expectedVersion: order.version })
        .expect(403);
    });
  });

  describe('валидация адреса доставки', () => {
    it('поддерживаемый адрес → supported=true с зоной; неизвестный → supported=false', async () => {
      const session = await registerCustomer(app);
      const supported = await api(app)
        .post('/api/checkout/validate-address')
        .set('Authorization', `Bearer ${session.token}`)
        .send({ address: DELIVERY_ADDRESS })
        .expect(201);
      expect(supported.body.supported).toBe(true);
      expect(supported.body.zone.id).toBe(FIX.zoneId);

      const unsupported = await api(app)
        .post('/api/checkout/validate-address')
        .set('Authorization', `Bearer ${session.token}`)
        .send({ address: 'Несуществующий бульвар, 404' })
        .expect(201);
      expect(unsupported.body.supported).toBe(false);
    });
  });
});
