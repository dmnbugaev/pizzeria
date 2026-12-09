# Безопасность «Anime Pizza»

## Аутентификация

- Пароли — **argon2** (`argon2` 0.45.2); в БД только хэши.
- **JWT access-токен** короткоживущий (заголовок Authorization, на клиенте —
  в памяти); **refresh-токен** — rotating, httpOnly SameSite-cookie.
- Ротация refresh: таблица `refresh_sessions` (familyId, tokenHash,
  replacedById, revokedAt) — повторное использование украденного токена
  отзывает всё семейство сессий.
- Guards: `jwt-auth.guard.ts`, `roles.guard.ts`
  (`apps/api/src/modules/auth/`).

## Авторизация (RBAC + object ownership)

- Роли: CUSTOMER, ADMIN, KITCHEN, COURIER.
- Защитный Proxy `OrderManagementProxy`: проверка владения и допустимости
  действия перед каждой операцией заказа (матрица — в
  [use-cases.md](./use-cases.md)); клиент видит только свои заказы, курьер —
  только назначенные доставки, кухня — только кухонные действия.
- Отказы: 401 (нет токена), 403 (`ACCESS_DENIED`), 404 (чужой объект не
  раскрывается).

## Защита API

- **helmet** — security-заголовки; **@nestjs/throttler** — rate limiting;
  строгая CORS-политика; `cookie-parser`.
- Валидация входа — Zod-схемы из `packages/contracts` на границе
  контроллеров (`zod-schema.pipe.ts`, `zod-validation.pipe.ts`);
  невалидный ввод отклоняется до доменной логики.
- Единый `api-exception.filter.ts`: доменные ошибки → стабильные коды
  (VALIDATION_FAILED, RESOURCE_CONFLICT, …) без утечки внутренностей.

## Целостность операций

- **Идемпотентность**: ключи для оформления заказа (`idempotency_records`,
  scope+key, sha256-хэш запроса, TTL 24 ч) и платежей
  (`payments.idempotencyKey`, `refunds.idempotencyKey`); повтор запроса
  возвращает исходный результат.
- **Optimistic locking**: `version` у заказа/корзины/платежа; конфликт → 409.
- **Транзакции**: создание заказа, платежа, снапшотов, истории, outbox —
  атомарно; внешние эффекты (SSE, уведомления) — после коммита (outbox,
  Observer с inbox-дедупликацией `processed_events`).
- **Аудит**: `audit_logs` (актор, действие, сущность, before/after,
  requestId, ip), `order_status_history`, `process_execution_events`.

## Данные и секреты

- Деньги — целые копейки (исключает ошибки округления в расчётах).
- Время — UTC (`Timestamptz`), отображение Europe/Moscow.
- Секреты — только переменные окружения; seed защищён от запуска в
  production и на нелокальных БД (`ALLOW_DEMO_SEED`, whitelist хостов).
- Платежи и Telegram — DEMO по умолчанию: реальные деньги и внешние API
  не затрагиваются.

## Зависимости

- `pnpm audit --prod` (срез 2026-12-09): **3 advisories** —
  high: Zod < 4.6.6 (GHSA-mrhx-c7xc-m3w5); moderate: minimatch
  (GHSA-g3hv-75wg-m249, GHSA-c859-jr93-m5j4).
- Zod зафиксирован на 3.25.76 совместимостью (`@vee-validate/zod`);
  переход на 4.x — отдельная миграция. Полная безопасность зависимостей
  **не заявляется**.

## Известные ограничения безопасности

- Внешний пентест не проводился; покрытие — unit/интеграционные тесты
  guards, proxy и идемпотентности. E2E-проверки безопасности — IN_PROGRESS.
- DemoPay — in-memory: его транзакционные ссылки не переживают рестарт.
- SSE требует fetch-based клиента с токеном; CSRF-защита refresh-cookie
  опирается на SameSite-политику.
