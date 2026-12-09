# Anime Pizza

Учебный fullstack-проект: сервис заказа пиццы с ролевыми кабинетами
(клиент, администратор, повар, курьер), демо-оплатой и трекингом заказа
в реальном времени.

> **Статус: пригоден для локальной демонстрации и защиты. Не
> production-ready.** Финальные проверки: unit 406/407 (1 известное
> падение), integration 72/72, E2E 32/32, compose lifecycle 1/1 —
> см. [docs/testing-report.md](docs/testing-report.md) и
> [docs/final-report.md](docs/final-report.md). Оплата и Telegram —
> только в демо-режиме.

## Стек

| Слой  | Технологии                                                                          |
| ----- | ----------------------------------------------------------------------------------- |
| Web   | Nuxt 4.7.1, Vue 3.5.47, Pinia 4.1.0, Tailwind 4.3.5, ECharts 6.1.0, bpmn-js 18.33.1 |
| API   | NestJS 11.2.12, Prisma 6.19.2, PostgreSQL 16, Zod 3.25.76                           |
| Общее | TypeScript 5.9.3, pnpm 10.34.9 (pinned), модульный монолит                          |
| Тесты | Vitest 3.2.7, Playwright 1.65.2                                                     |
| CI    | GitHub Actions (`.github/workflows/ci.yml`)                                         |

Структура монорепозитория: `apps/api`, `apps/web`, `packages/contracts`,
`packages/shared`.

## Требования

- Node.js ≥ 24
- PostgreSQL 16 (локально или через Docker Compose)
- pnpm 10.34.9 — вызывается закреплённой версией через `npm exec` (ниже)

## Установка и запуск (локально)

Все команды выполняются из корня репозитория:

```bash
# 1. Установка зависимостей
npm exec --yes --package=pnpm@10.34.9 -- pnpm install

# 2. Переменные окружения
cp .env.example apps/api/.env   # или экспортируйте переменные в shell
# Обязательно задайте DATABASE_URL, JWT_ACCESS_SECRET, JWT_REFRESH_SECRET

# 3. Миграции на чистую БД (production-режим миграций)
npm exec --yes --package=pnpm@10.34.9 -- pnpm --filter @anime-pizza/api prisma:deploy

# 4. Демо-данные — ТОЛЬКО для одноразовой локальной БД.
#    Seed деструктивен и откажется работать без явного флага:
ALLOW_DEMO_SEED=true npm exec --yes --package=pnpm@10.34.9 -- pnpm --filter @anime-pizza/api prisma:seed

# 5. Dev-режим (web + api параллельно)
npm exec --yes --package=pnpm@10.34.9 -- pnpm dev

# Сборка / проверки
npm exec --yes --package=pnpm@10.34.9 -- pnpm build
npm exec --yes --package=pnpm@10.34.9 -- pnpm typecheck
npm exec --yes --package=pnpm@10.34.9 -- pnpm test              # unit (api + web)
npm exec --yes --package=pnpm@10.34.9 -- pnpm test:integration  # API + PostgreSQL
npm exec --yes --package=pnpm@10.34.9 -- pnpm test:e2e          # Playwright
```

Для разработки с изменяющейся схемой вместо `prisma:deploy` используйте
`prisma:migrate` (`prisma migrate dev`).

## Запуск через Docker Compose

```bash
docker compose up --build
```

Поднимаются три сервиса (postgres + api + web) с healthchecks. Контейнер API
автоматически применяет миграции перед запуском. Для заполнения одноразовой
локальной БД демонстрационными данными после запуска выполните:

```bash
docker compose exec -e ALLOW_DEMO_SEED=true api pnpm --filter @anime-pizza/api prisma:seed
```

Seed удаляет прежние демонстрационные данные; не запускайте его на рабочей БД.

### URL

| Режим                | Web                   | API                                             | OpenAPI/Swagger                |
| -------------------- | --------------------- | ----------------------------------------------- | ------------------------------ |
| Локальный dev        | http://localhost:3000 | http://localhost:3001/api                       | http://localhost:3001/api/docs |
| Docker Compose       | http://localhost:3000 | http://localhost:3001/api                       | http://localhost:3001/api/docs |
| PostgreSQL (Compose) | —                     | `localhost:55432` (user/pass/db: `anime_pizza`) | —                              |

Подробнее — [docs/deployment.md](docs/deployment.md).

## Демо-аккаунты (после seed)

| Роль     | Email                      | Пароль          |
| -------- | -------------------------- | --------------- |
| customer | customer@anime-pizza.local | AnimePizza2026! |
| admin    | admin@anime-pizza.local    | AnimePizza2026! |
| kitchen  | kitchen@anime-pizza.local  | AnimePizza2026! |
| courier  | courier@anime-pizza.local  | AnimePizza2026! |

Оплата (DemoPay) и Telegram-уведомления работают в демо-режиме
(по умолчанию) — реальные платежи и отправка сообщений не выполняются.

## Основные страницы

| Путь                        | Назначение                                       | Роль           |
| --------------------------- | ------------------------------------------------ | -------------- |
| `/`                         | Главная                                          | все            |
| `/catalog`, `/product/[id]` | Каталог и карточка пиццы (добавки — Decorator)   | все            |
| `/cart`, `/checkout`        | Корзина и оформление заказа (quote → confirm)    | customer       |
| `/orders/[id]`              | Трекинг заказа (SSE в реальном времени)          | customer       |
| `/account`                  | Профиль                                          | авторизованные |
| `/login`, `/register`       | Аутентификация                                   | гость          |
| `/admin`                    | Кабинет администратора (заказы, меню, аналитика) | admin          |
| `/kitchen`                  | Кухонная очередь                                 | kitchen        |
| `/courier`                  | Доставки курьера                                 | courier        |
| `/processes`                | Просмотр BPMN-схем (bpmn-js)                     | все            |
| `/math-model`               | Параметры математической модели                  | все            |
| `/demo`                     | Демо-сценарии                                    | все            |

## CI

GitHub Actions workflow `.github/workflows/ci.yml` на push в `main` и PR:
`pnpm install --frozen-lockfile` → сборка пакетов → `prisma generate` →
typecheck → unit-тесты → `prisma migrate deploy` на сервисный PostgreSQL →
интеграционные тесты → build.

## Документация

- [Итоговый отчёт](docs/final-report.md)
- [Требования](docs/requirements.md)
- [Архитектура](docs/architecture.md)
- [Архитектурные решения (ADR)](docs/architecture-decisions.md)
- [Предметная модель](docs/domain-model.md)
- [REST API и OpenAPI](docs/api.md)
- [Трассировка требований](docs/requirements-traceability.md)
- [Паттерны проектирования](docs/design-patterns.md)
- [BPMN: маппинг на backend](docs/bpmn-execution-mapping.md)
- [Отчёт о тестировании](docs/testing-report.md)
- [Развёртывание](docs/deployment.md)
- [Безопасность](docs/security.md)
- [Известные ограничения](docs/known-limitations.md)
- [Реестр проекта](docs/project-register.md)
