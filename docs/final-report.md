# Итоговый отчёт — «Anime Pizza»

Дата среза: 2026-12-09. Документ фиксирует **фактические** результаты
финальной волны проверок. Проект **пригоден для локальной
демонстрации и защиты**; он **не production-ready**, и не все требования
полностью завершены (см. раздел «Дефекты и риски» и
[known-limitations.md](./known-limitations.md)).

## 1. Summary

- Fullstack-сервис заказа пиццы: Nuxt 4 + NestJS 11 + PostgreSQL 16,
  монорепозиторий pnpm, модульный монолит.
- Финальные проверки: unit 406/407, integration 72/72, 5/5 файлов,
  E2E 32/32, compose lifecycle 1/1, BPMN retest 4/4, builds и оба
  Docker-образа успешны, root typecheck зелёный, lint 0 errors / 54 warnings.
- Единственное открытое падение: `fulfillment.test.ts`
  (PAYMENT_FAILED vs INVALID_ORDER_TRANSITION) — не исправлено,
  задокументировано.
- 14 паттернов GoF реализованы; 12 VERIFIED, 2 IN_PROGRESS
  (затронуты падающим тестом).

## 2. Запуск

Точные команды — в [README.md](../README.md) и
[deployment.md](./deployment.md). Кратко:

```bash
npm exec --yes --package=pnpm@10.34.9 -- pnpm install
npm exec --yes --package=pnpm@10.34.9 -- pnpm --filter @anime-pizza/api prisma:deploy
ALLOW_DEMO_SEED=true npm exec --yes --package=pnpm@10.34.9 -- pnpm --filter @anime-pizza/api prisma:seed
npm exec --yes --package=pnpm@10.34.9 -- pnpm dev
```

Compose: `docker compose up --build` (API автоматически применяет миграции).
Для одноразовой локальной БД демо-данные загружаются командой
`docker compose exec -e ALLOW_DEMO_SEED=true api pnpm --filter @anime-pizza/api prisma:seed`.
Seed деструктивен. Проверено: 8 миграций, 60 продуктов в сохранённой демо-БД,
сервисы postgres/api/web healthy, `/api/health/ready` → 200.

URL: web http://localhost:3000, API http://localhost:3001/api,
OpenAPI/Swagger http://localhost:3001/api/docs, PostgreSQL (compose)
localhost:55432.

## 3. Демо-аккаунты

| Роль | Email | Пароль |
|---|---|---|
| customer | customer@anime-pizza.local | AnimePizza2026! |
| admin | admin@anime-pizza.local | AnimePizza2026! |
| kitchen | kitchen@anime-pizza.local | AnimePizza2026! |
| courier | courier@anime-pizza.local | AnimePizza2026! |

## 4. Страницы

| Путь | Назначение | Роль |
|---|---|---|
| `/` | Главная | все |
| `/catalog`, `/product/[id]` | Каталог, карточка пиццы (добавки — Decorator) | все |
| `/cart`, `/checkout` | Корзина, оформление (quote → confirm) | customer |
| `/orders/[id]` | Трекинг заказа (SSE) | customer |
| `/account` | Профиль | авторизованные |
| `/login`, `/register` | Аутентификация | гость |
| `/admin` | Кабинет администратора (заказы, меню, аналитика) | admin |
| `/kitchen` | Кухонная очередь | kitchen |
| `/courier` | Доставки курьера | courier |
| `/processes` | BPMN-схемы (bpmn-js) | все |
| `/math-model` | Параметры математической модели | все |
| `/demo` | Демо-сценарии | все |

UX-аудит (реальный Chrome, вьюпорты 320/390/1280) подтвердил основные
страницы; см. ограничения в разделе 8.

## 5. Паттерны GoF (14)

Полное описание — [design-patterns.md](./design-patterns.md).
Пути относительно `apps/api/src/modules/`.

| # | Паттерн | Ключевой файл | Тест | Статус |
|---|---|---|---|---|
| 1 | Strategy | `mathematical-model/pricing/*`, `estimation/fulfillment-estimation.ts` | `pricing-strategy.test.ts` | VERIFIED |
| 2 | Observer | `business-processes/application/events/event-dispatcher.ts` | `event-dispatcher.test.ts` | VERIFIED |
| 3 | Factory Method | `payments/factory/payment-creator.ts`; production call — `payments/payment-operations.service.ts` через `OnlinePaymentCreator` | `payment-creator.test.ts` | VERIFIED |
| 4 | Abstract Factory | `fulfillment/domain/fulfillment.factory.ts` | `fulfillment.test.ts` (падает) | IN_PROGRESS |
| 5 | Decorator | `catalog/domain/pizza-component.ts` | `pizza-decorator.test.ts` | VERIFIED |
| 6 | Command | `orders/domain/order-command.ts` | `order-command.test.ts` | VERIFIED |
| 7 | Singleton (per process) | `mathematical-model/config/mathematical-model-configuration.registry.ts` | `…registry.test.ts` | VERIFIED |
| 8 | Facade | `checkout/order-checkout.facade.ts` | HTTP quote/confirm (integration) | VERIFIED |
| 9 | Adapter | `integrations/demo-payments/*`, `integrations/telegram/*` | adapter/contract-тесты | VERIFIED |
| 10 | Iterator | `orders/domain/order-component.iterator.ts` | `order-component.iterator.test.ts` | VERIFIED |
| 11 | Composite | `orders/domain/order-component.ts` | `order-component.test.ts` | VERIFIED |
| 12 | Template Method | `fulfillment/domain/order-fulfillment.process.ts` | `fulfillment.test.ts` (падает) | IN_PROGRESS |
| 13 | State | `orders/domain/order-state.ts` (14 состояний) | `order-state.test.ts` | VERIFIED |
| 14 | Proxy | `orders/application/order-management.proxy.ts` | `order-management.proxy.test.ts` | VERIFIED |

## 6. Математическая модель

- Документы: [mathematical-model.md](./mathematical-model.md),
  [mathematical-model-examples.md](./mathematical-model-examples.md),
  [model-assumptions.md](./model-assumptions.md).
- Состав: расчёт итога заказа в целых копейках (скидки, промокод,
  free delivery после скидок — ADR-005), жадный планировщик печи
  (не оптимален по makespan), стратегии прогноза времени
  (pickup/delivery), метрики точности MAE/RMSE (получены на seed-данных).
- Параметры версии модели — Singleton-реестр,
  `GET /api/model/parameters`, страница `/math-model`.
- Покрытие: unit-тесты матмодели зелёные; общий unit-прогон имеет один
  несвязанный сбой fulfillment (см. раздел 9).

## 7. Соответствие BPMN

- Две диаграммы (BPMN 1 «Оформление и обработка заказа», BPMN 2
  «Приготовление и выполнение заказа») с moddle-валидацией; ретест
  BPMN-проверок — **4/4**.
- Построчный маппинг каждого material-элемента на backend-операции и
  состояния: [bpmn-execution-mapping.md](./bpmn-execution-mapping.md);
  машиночитаемая версия —
  `apps/api/src/modules/business-processes/definitions.ts`
  (`ORDER_PROCESSING_ELEMENT_MAPPINGS`, `ORDER_FULFILLMENT_ELEMENT_MAPPINGS`).
- Каждый переход состояния заказа несёт `bpmnEventId` в квитанции
  команды и `order_status_history.processEventId`.
- UX-проверка `/processes`: initial zoom = 1, стартовое событие
  и fit-viewport подтверждены.
- Ветки возврата после неуспешной оплаты при получении — совместимая
  интерпретация (см. «Неоднозначности источников» в
  [bpmn-analysis.md](./bpmn-analysis.md)).

## 8. Тесты — фактические результаты

| Проверка | Результат | Артефакт |
|---|---|---|
| Root unit | **406 passed / 1 failed из 407** (API 358/359, Web 45/45, shared 3/3) | падение см. раздел 9 |
| Integration | **72/72**, 5/5 файлов | `/tmp/anime-pizza-integration-final.log` |
| Full E2E (Playwright) | **32/32** (16 Chromium + 16 mobile), без initial failures и retry | — |
| Lifecycle UI collect-payment | 3/3 на каждом проекте | — |
| BPMN retest | 4/4 | — |
| Compose lifecycle E2E | 1/1 | `/tmp/anime-pizza-compose-e2e.log` |
| Root typecheck (+ tsconfig.test) | зелёный | — |
| Lint | 0 errors / 54 warnings | — |
| Builds (API, Web) и Docker images | успешны (оба) | — |
| Compose стек | postgres/api/web healthy, `/api/health/ready` 200, Web/OpenAPI/Swagger/BPMN XML 200; 8 миграций, 60 продуктов | — |
| Образы | arm64, USER node (Colima arm64); amd64 **не проверен** | — |
| Secret-history scan | подозрительных записей 0 (не доказательство отсутствия всех секретов) | — |
| Coverage | **не измерялся** | — |
| `pnpm audit --prod` | 3 advisories (см. раздел 9) | — |

## 9. Дефекты и риски

### Открытый дефект (не скрывается, не исправлен)

- `apps/api/src/modules/fulfillment/domain/fulfillment.test.ts`:
  тест ожидает `PAYMENT_FAILED`, фактически получает
  `INVALID_ORDER_TRANSITION`. Из-за этого PATTERN-004 (Abstract Factory)
  и PATTERN-012 (Template Method) остаются IN_PROGRESS, unit-прогон —
  406/407.

### Остаточные риски и непроверенное

- `pnpm audit --prod`: high Zod < 4.6.6 (GHSA-mrhx-c7xc-m3w5; Zod 3
  зафиксирован совместимостью с vee-validate), 2 moderate minimatch
  (GHSA-g3hv-75wg-m249, GHSA-c859-jr93-m5j4).
- Coverage не измерялся; 54 lint-warnings не разобраны.
- UX-ограничения: live HTTP 429 (throttling) в браузере не вызывался;
  nonempty badge подтверждён evidence frontend-агента, а независимый
  retest видел только пустую корзину; slow-network, ручной pan,
  SVG fullscreen/download и опасные demo-действия не проверялись.
  Empty states и populated operational cards проверены.
- Архитектурные ограничения: DemoPay in-memory; Singleton и SSE —
  per process; фоновой reconcile-воркер отсутствует; seed деструктивен.
- Не проверялись: production deploy, LIVE Telegram, реальные платежи,
  нагрузочные тесты, внешний пентест, amd64-сборка.

Полный список — [known-limitations.md](./known-limitations.md).

## 10. Требования — счётчики из матрицы

По фактическим строкам [requirements-traceability.md](./requirements-traceability.md)
(срез 2026-12-09; VERIFIED только по выполненным проверкам):

| Категория | Всего | VERIFIED | IN_PROGRESS | IMPLEMENTED |
|---|---|---|---|---|
| Функциональные/back/db/bpmn/math/sec/test/doc (раздел 1) | 28 | 26 | 1 | 1 |
| Паттерны GoF (раздел 2) | 14 | 12 | 2 | 0 |
| **Итого** | **42** | **38** | **3** | **1** |

IN_PROGRESS: TEST-001 (unit 406/407, падение `fulfillment.test.ts`),
PATTERN-004 и PATTERN-012 (тот же тест). IMPLEMENTED: DOC-002.
FRONT-005 (дашборды аналитики) — VERIFIED по E2E `/math-model`
(8 charts, 375/768/1280px). Статусы «все требования завершены»
не заявляются.

## 11. Сценарий защиты (демонстрация)

1. **Запуск**: compose-стек healthy, `/api/health/ready` 200 —
   показать README/deployment и `docker compose ps`.
2. **Клиентский путь** (customer): каталог → карточка пиццы с добавками
   (Decorator) → корзина → checkout (quote с прогнозом времени, Facade +
   Strategy) → создание заказа → демо-оплата (Factory Method, production
   call `OnlinePaymentCreator`) → трекинг по SSE.
3. **Оплата при получении**: lifecycle collect-payment (E2E 3/3) —
   выдача/доставка с фиксацией оплаты.
4. **Ролевые кабинеты**: admin (подтверждение, назначение курьера,
   возврат — Proxy/RBAC), kitchen (Command), courier (State-переходы).
5. **BPMN**: `/processes` — обе диаграммы, zoom/fit; соответствие
   элементов — bpmn-execution-mapping и `definitions.ts`.
6. **Матмодель**: `/math-model` и `GET /api/model/parameters` —
   Singleton-реестр версий; формулы — mathematical-model.md.
7. **Устойчивость**: рассказ по integration-доказательствам —
   идемпотентность платежей (replay, crash recovery), outbox
   lease/retry/backoff, Observer inbox-дедупликация.
8. **Честные ограничения**: открытый unit-дефект, 3 advisories,
   отсутствие coverage/production deploy — по разделу 9.

Подробные гайды: [demonstration-guide.md](./demonstration-guide.md),
[defense-guide.md](./defense-guide.md),
[user-guide.md](./user-guide.md),
[administrator-guide.md](./administrator-guide.md),
[kitchen-guide.md](./kitchen-guide.md),
[courier-guide.md](./courier-guide.md).
