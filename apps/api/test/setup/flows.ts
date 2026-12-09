import './test-env.js';
import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import type request from 'supertest';
import { api } from './test-app.js';
import { DELIVERY_ADDRESS, FIX, FIXTURE_EMAILS, FIXTURE_PASSWORD } from './fixtures.js';

export interface Session {
  token: string;
  userId: string;
}

export const CONTACT = {
  customerName: 'Тест Покупатель',
  phone: '+79161234567',
} as const;

let emailSequence = 0;

/** Регистрирует уникального покупателя и возвращает access token. */
export async function registerCustomer(app: INestApplication): Promise<Session> {
  emailSequence += 1;
  const email = `it-customer-${Date.now()}-${emailSequence}@anime-pizza.test`;
  const response = await api(app)
    .post('/api/auth/register')
    .send({ email, password: FIXTURE_PASSWORD, name: 'Тест Покупатель', phone: CONTACT.phone })
    .expect(201);
  return { token: response.body.accessToken as string, userId: response.body.user.id as string };
}

const sessionCache = new Map<string, Session>();

export async function loginUser(app: INestApplication, email: string, password = FIXTURE_PASSWORD): Promise<Session> {
  // Кэшируем сессии ролей: POST /auth/login ограничен 10 запросами/мин.
  // JWT валиден независимо от экземпляра приложения (общий секрет и БД).
  const cached = sessionCache.get(email);
  if (cached) return cached;
  const response = await api(app).post('/api/auth/login').send({ email, password }).expect(200);
  const session = { token: response.body.accessToken as string, userId: response.body.user.id as string };
  sessionCache.set(email, session);
  return session;
}

export const loginAdmin = (app: INestApplication): Promise<Session> => loginUser(app, FIXTURE_EMAILS.admin);
export const loginKitchen = (app: INestApplication): Promise<Session> => loginUser(app, FIXTURE_EMAILS.kitchen);
export const loginCourier = (app: INestApplication): Promise<Session> => loginUser(app, FIXTURE_EMAILS.courier);
export const loginCourier2 = (app: INestApplication): Promise<Session> => loginUser(app, FIXTURE_EMAILS.courier2);

export interface CreatedOrder {
  orderId: string;
  status: string;
  version: number;
  total: number;
}

export interface CheckoutOptions {
  paymentMethod: 'ONLINE' | 'ON_RECEIPT';
  fulfillmentMethod?: 'PICKUP' | 'DELIVERY';
  idempotencyKey?: string;
}

/**
 * Полный путь покупателя: добавить пиццу в корзину → quote → confirm.
 * Возвращает созданный заказ.
 */
export async function checkoutOrder(app: INestApplication, session: Session, options: CheckoutOptions): Promise<CreatedOrder> {
  const fulfillment = options.fulfillmentMethod ?? 'PICKUP';
  const cart = await api(app)
    .post('/api/cart/items')
    .set('Authorization', `Bearer ${session.token}`)
    .send({ productId: FIX.pizzaId, quantity: 1 })
    .expect(201);

  const quoteRequest: Record<string, unknown> = {
    cartId: cart.body.id,
    fulfillmentMethod: fulfillment,
    contact: CONTACT,
  };
  if (fulfillment === 'DELIVERY') quoteRequest.deliveryAddress = { address: DELIVERY_ADDRESS };
  const quote = await api(app)
    .post('/api/checkout/quote')
    .set('Authorization', `Bearer ${session.token}`)
    .send(quoteRequest)
    .expect(201);

  const confirm = await api(app)
    .post('/api/checkout/confirm')
    .set('Authorization', `Bearer ${session.token}`)
    .send({
      quoteId: quote.body.id,
      paymentMethod: options.paymentMethod,
      idempotencyKey: options.idempotencyKey ?? randomUUID(),
    })
    .expect(201);
  return {
    orderId: confirm.body.id as string,
    status: confirm.body.status as string,
    version: confirm.body.version as number,
    total: confirm.body.total as number,
  };
}

/** Актуальные status/version заказа из БД через API. */
export async function getOrder(app: INestApplication, session: Session, orderId: string): Promise<{ status: string; version: number; payment: { status: string } | null }> {
  const response = await api(app)
    .get(`/api/orders/${orderId}`)
    .set('Authorization', `Bearer ${session.token}`)
    .expect(200);
  return response.body;
}

interface ActionOptions {
  reason?: string;
  extra?: Record<string, unknown>;
  expectedStatus?: number;
}

/**
 * POST действия над заказом с expectedVersion.
 * fullPath включает id заказа и суффикс действия, например
 * `/api/kitchen/orders/<id>/start` или `/api/admin/orders/<id>/confirm`.
 */
export function postAction(
  app: INestApplication,
  session: Session,
  fullPath: string,
  expectedVersion: number,
  options: ActionOptions = {},
): request.Test {
  const body: Record<string, unknown> = { expectedVersion };
  if (options.reason) body.reason = options.reason;
  if (options.extra) Object.assign(body, options.extra);
  const pending = api(app)
    .post(fullPath)
    .set('Authorization', `Bearer ${session.token}`)
    .send(body);
  if (options.expectedStatus !== undefined) pending.expect(options.expectedStatus);
  return pending;
}
