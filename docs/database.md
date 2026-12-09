# База данных «Anime Pizza»

СУБД: PostgreSQL. ORM: Prisma 6.19.2. Схема:
`apps/api/prisma/schema.prisma` (≈ 1000 строк, 40 моделей, 26 enum'ов).
Концептуальная модель — [er-model-chen.md](./er-model-chen.md).

## 1. Миграции (фактические, 8 штук)

| # | Миграция | Содержание |
|---|---|---|
| 1 | `20261208180000_initial` | Базовая схема: пользователи, каталог, корзины, заказы, оплаты, доставка, кухня, уведомления, outbox |
| 2 | `20261208183741_auth_fulfillment_extensions` | Расширения аутентификации (refresh-сессии) и исполнения заказов |
| 3 | `20261208184509_delivery_tariff_directory` | Тарифный справочник зон доставки (baseFee, perKmRate, порог, адреса) |
| 4 | `20261208215100_observer_process_tracking` | Inbox обработанных событий, трекинг исполнения BPMN-процессов |
| 5 | `20261208215200_refund_idempotency` | Идемпотентность возвратов (ключи, providerRef) |
| 6 | `20261208223000_catalog_presentation_flags` | Признаки представления и доступности каталога |
| 7 | `20261209001000_payment_attempt_operations` | Стабильные operationKey платёжных попыток и восстановление операций |
| 8 | `20261209003000_telegram_chat_binding` | Привязка Telegram chat_id к клиентскому профилю |

## 2. Логическая модель (основные сущности)

- **Пользователи**: `users` (роль, citext-email, argon2-хэш, version),
  `customer_profiles`, `couriers`, `refresh_sessions` (ротация refresh-токенов,
  familyId для отзыва семейства).
- **Каталог**: `product_categories`, `products` (kind: PIZZA/DRINK/SNACK/
  DESSERT/COMBO/SAUCE, basePrice в копейках), `pizza_sizes`
  (priceMultiplierBps), `dough_types` (priceDelta), `ingredients`
  (extraPrice, аллергены), `product_ingredients` (состав, isRemovable),
  `combos`/`combo_items`.
- **Акции**: `promotions` (PERCENTAGE/FIXED_AMOUNT/FREE_DELIVERY, окно
  действия), `pricing_rules` (пороги, bps, freeDelivery).
- **Корзина и расчёт**: `carts` (status ACTIVE/CHECKED_OUT/ABANDONED,
  version), `cart_items`, `cart_item_options` (INCLUDED/EXTRA/REMOVED),
  `checkout_quotes` (TTL `expiresAt`, снапшоты расчёта, inputHash,
  статусы VALID/EXPIRED/CONSUMED).
- **Заказ**: `orders` (14-значный enum `OrderStatus`, version для
  optimistic locking, снапшоты контактов, суммы в копейках),
  `order_items` + `order_item_ingredients` (полные снапшоты),
  `order_status_history` (кто/когда/почему), `order_problems`.
- **Оплата**: `payments` (provider, transactionRef, idempotencyKey —
  уникальные), `payment_attempts` (попытки с нумерацией),
  `refunds` (idempotencyKey, providerRef).
- **Доставка**: `delivery_zones` (тарифы, supportedAddresses JSON,
  maxDistanceKm), `delivery_addresses`, `deliveries` (статусы, снапшоты
  адреса/получателя, courierId).
- **Кухня**: `kitchen_resources` (OVEN/PREP_STATION/PACKAGING_STATION,
  capacity), `kitchen_tasks` (sequence, статусы, ресурс, исполнитель),
  `quality_checks`.
- **Уведомления**: `notifications` (каналы EMAIL/SMS/PUSH/IN_APP/TELEGRAM,
  dedupeKey уникален на пользователя), `notification_delivery_attempts`.
- **Матмодель**: `mathematical_model_configurations`,
  `mathematical_model_versions`, `order_calculation_snapshots`,
  `order_time_predictions`.
- **Процессы и надёжность**: `business_process_definitions`,
  `process_execution_events`, `processed_events` (inbox: уникальная пара
  eventId+handlerName), `outbox_events` (status/attempts/availableAt),
  `idempotency_records` (scope+key уникальны), `audit_logs`.

## 3. Физический уровень

- PK — UUID (`@db.Uuid`), email — `citext` (регистронезависимый).
- Деньги — `Int` в копейках; время — `Timestamptz(3)` (UTC).
- Оптимистичная блокировка: поле `version` у users, products, carts,
  orders, payments, deliveries, kitchen_tasks и др.; обновления — через
  `updateMany` с условием на version (см. checkout: счётчик обновлённых
  строк ≠ 1 → конфликт).
- Уникальные ограничения: `users.email`, `orders.number/cartId/quoteId`,
  `payments.transactionRef/idempotencyKey`, `idempotency_records(scope,key)`,
  `processed_events(eventId,handlerName)`, `notifications(userId,dedupeKey)`,
  составные PK у `product_ingredients`, `combo_items`.
- Внешние ключи с осознанными `onDelete`: Cascade для принадлежащих данных
  (позиции заказа), Restrict для справочников (продукты, зоны), SetNull для
  опциональных связей (купон, курьер).
- Ключевые индексы: `orders(status, createdAt)`, `orders(customerId,
  createdAt)`, `outbox_events(status, availableAt)` (выборка ретраев),
  `idempotency_records(expiresAt)` (очистка), `deliveries(courierId, status)`
  (экран курьера), `kitchen_tasks(status, resourceId, createdAt)` (очередь),
  `checkout_quotes(status, expiresAt)` (инвалидация TTL).

## 4. Seed (фактические объёмы, `prisma/seed.ts`)

Детерминированный (фиксированный PRNG-seed), защищён от нелокальных БД
(`ALLOW_DEMO_SEED=true`, запрет при NODE_ENV=production, whitelist хостов).

- Пользователи: **41** — 30 клиентов, 2 админа, 4 повара, 5 курьеров;
  пароль всех — `AnimePizza2026!` (argon2).
- Категории: 6 (PIZZA, DRINK, SNACK, DESSERT, COMBO, SAUCE).
- Продукты: 25 пицц, 10 напитков, 10 снеков, 5 десертов, 5 соусов,
  5 комбо — **60 позиций**; 20 ингредиентов; рецепты пицц по 4 ингредиента.
- Акции: 3 (WELCOME10 — 10%, FREE_DELIVERY от 2000 ₽, FIXED500 — 500 ₽)
  + 3 pricing-правила.
- Зоны доставки: «Центр» (base 14 900 коп., 4 900 коп./км, порог 200 000 коп.,
  адреса с фиксированными дистанциями) и «Север» (base 19 900 коп.,
  5 900 коп./км, порог 220 000 коп.) и др.
- Заказы: **ровно 200** (инвариант в коде seed), ≥ 300 позиций заказов,
  распределение по всем 14 статусам с правдоподобными историями
  (`order_status_history`), платежами, доставками, задачами кухни,
  уведомлениями и предсказаниями времени.
