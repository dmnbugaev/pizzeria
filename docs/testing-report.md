# Отчёт о тестировании — «Anime Pizza»

Дата среза: 2026-12-09 (финальная волна проверок). Отчёт отражает
**фактически выполненные** прогоны. Проект пригоден для локальной
демонстрации/защиты; production-готовность не заявляется.

## Сводка

| Направление | Результат | Статус |
|---|---|---|
| Root unit (Vitest) | **406 passed / 1 failed из 407** (API 358/359, Web 45/45, shared 3/3) | IN_PROGRESS (1 падение, см. ниже) |
| API integration (Vitest + PostgreSQL) | **72/72**, 5/5 файлов; лог `/tmp/anime-pizza-integration-final.log` | VERIFIED |
| Full E2E (Playwright) | **32/32** (16 Chromium + 16 mobile), без initial failures и retry | VERIFIED |
| Lifecycle UI collect-payment | 3/3 на каждом проекте | VERIFIED |
| BPMN retest | 4/4 | VERIFIED |
| Compose lifecycle E2E | 1/1; лог `/tmp/anime-pizza-compose-e2e.log` | VERIFIED |
| Root typecheck (+ tsconfig.test) | зелёный | VERIFIED |
| Lint (ESLint) | 0 errors / 54 warnings | VERIFIED (warnings не разобраны) |
| Builds (API `nest build`, Web `nuxi build`) | успешны | VERIFIED |
| Docker images (api, web) | оба собраны; arm64, USER node (Colima arm64); amd64 **не проверен** | VERIFIED (arm64) |
| Compose стек | postgres/api/web healthy; `/api/health/ready` 200; Web/OpenAPI/Swagger/BPMN XML 200; 8 миграций, 60 продуктов | VERIFIED |
| UX-аудит (реальный Chrome, 320/390/1280) | основные страницы подтверждены; BPMN zoom=1/start event/fit | VERIFIED с ограничениями (см. ниже) |
| Secret-history scan | подозрительных записей 0 (не доказательство отсутствия всех секретов) | VERIFIED |
| Coverage | **не измерялся** — чисел покрытия нет | NOT_STARTED |

## Известное падение unit-теста (не скрывается)

- Файл: `apps/api/src/modules/fulfillment/domain/fulfillment.test.ts`.
- Ожидание теста: `PAYMENT_FAILED`; фактически: `INVALID_ORDER_TRANSITION`.
- Дефект **не исправлен**; из-за него PATTERN-004 (Abstract Factory) и
  PATTERN-012 (Template Method) остаются IN_PROGRESS в трассировке.
- Все остальные 406 тестов зелёные.

## Детали по направлениям

### Unit (Vitest)

- API (359): доменные тесты математической модели (pricing, estimation,
  scheduling, accuracy), все 14 паттернов GoF, адаптеры DemoPay/Telegram,
  security-регрессии (IDOR, DTO, courier path), платёжные гонки.
- Web (45): компоненты/сторы/композаблы.
- shared (3).

### Integration (Vitest + реальный PostgreSQL)

72/72, 5/5 файлов; лог `/tmp/anime-pizza-integration-final.log`.
Покрываются auth, checkout (quote → confirm), демо-оплата (идемпотентность,
гонки, crash recovery, PENDING и cancel→settle), fulfillment, refund и outbox.
SSE проверен отдельными unit-тестами и браузерным подключением, а не этими
72 integration-тестами. В CI интеграционные тесты идут после
`prisma migrate deploy` на PostgreSQL 16.

### E2E (Playwright)

32/32: 16 сценариев на desktop Chromium + те же 16 на mobile-проекте;
initial failures и retry отсутствуют. Lifecycle UI collect-payment —
3/3 на каждом проекте. Populated operational cards (кухня/курьер/админ
с реальными данными) покрыты E2E.

### Compose lifecycle

Полный цикл на Docker Compose (Colima arm64): подъём стека, healthchecks,
миграции (8), 60 продуктов в сохранённой демо-БД, проверки `/api/health/ready`, Web,
OpenAPI/Swagger, BPMN XML — 1/1, лог `/tmp/anime-pizza-compose-e2e.log`.

### UX-аудит

Реальный Chrome, вьюпорты 320/390/1280: основные страницы подтверждены;
страница BPMN — initial zoom = 1, виден start event, fit-viewport.
Сохранённые примеры: [формула цены 320px](./screenshots/product-320-price-formula.png),
[BPMN 390px](./screenshots/bpmn-390-initial.png),
[BPMN 1280px](./screenshots/bpmn-1280-initial.png),
[матмодель 320px](./screenshots/math-model-320.png).
Ограничения аудита (честно):

- live HTTP 429 (throttling) в браузере не вызывался;
- nonempty badge подтверждён evidence frontend-агента, а независимый
  retest видел только пустую корзину;
- slow-network, ручной pan, SVG fullscreen/download и опасные demo-действия
  не проверялись; empty states и populated operational cards проверены.

### Статический анализ

- Root `pnpm typecheck` (включая tsconfig.test) — зелёный.
- ESLint: 0 errors, 54 warnings (warnings не разобраны).

### Безопасность зависимостей

`pnpm audit --prod`: **3 advisories** —

| Severity | Пакет | Advisory |
|---|---|---|
| high | zod < 4.6.6 | GHSA-mrhx-c7xc-m3w5 |
| moderate | minimatch | GHSA-g3hv-75wg-m249 |
| moderate | minimatch | GHSA-c859-jr93-m5j4 |

Zod зафиксирован на 3.25.76 совместимостью (`@vee-validate/zod`);
обновление до 4.x — отдельная миграция. Полная безопасность зависимостей
**не заявляется**.

### Что не проверялось

Coverage (не измерялся), production deploy, LIVE Telegram, реальные
платежи, нагрузочные тесты, внешний пентест, amd64-сборка образов.
