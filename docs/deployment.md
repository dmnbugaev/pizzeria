# Развёртывание — «Anime Pizza»

Документ описывает **локальное и compose-развёртывание**, которые
проверялись в проекте. Production-деплой не выполнялся и не заявляется
(см. [known-limitations.md](./known-limitations.md)).

## 1. Локальный запуск (dev)

Требования: Node.js ≥ 24, PostgreSQL 16, pnpm 10.34.9 через `npm exec`.

```bash
npm exec --yes --package=pnpm@10.34.9 -- pnpm install
cp .env.example apps/api/.env      # задайте DATABASE_URL и JWT-секреты
npm exec --yes --package=pnpm@10.34.9 -- pnpm --filter @anime-pizza/api prisma:deploy
ALLOW_DEMO_SEED=true npm exec --yes --package=pnpm@10.34.9 -- pnpm --filter @anime-pizza/api prisma:seed
npm exec --yes --package=pnpm@10.34.9 -- pnpm dev
```

- Web: http://localhost:3000, API: http://localhost:3001/api,
  Swagger: http://localhost:3001/api/docs.

### Переменные окружения (`.env.example`)

| Переменная | Назначение |
|---|---|
| `DATABASE_URL` | Строка подключения Prisma (PostgreSQL) |
| `PORT` | Порт API (по умолчанию 3001) |
| `WEB_ORIGIN` | Origin веб-клиента для CORS |
| `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET` | Секреты JWT (≥ 32 байт) |
| `TELEGRAM_MODE` | `DEMO` (по умолчанию) или `LIVE` |
| `TELEGRAM_BOT_TOKEN` | Токен бота (только для LIVE) |
| `ALLOW_DEMO_SEED` | `true` разрешает деструктивный seed (только локально) |

## 2. Docker Compose

Файл `compose.yml` описывает три сервиса:

| Сервис | Образ / Dockerfile | Порты | Примечания |
|---|---|---|---|
| postgres | postgres:16.11-alpine (pinned digest) | 55432→5432 | volume `anime-pizza-postgres`, healthcheck `pg_isready` |
| api | `infrastructure/docker/api.Dockerfile` | 3001 | healthcheck `GET /api/health`, `ALLOW_DEMO_SEED=true`, `TELEGRAM_MODE=DEMO` |
| web | `infrastructure/docker/web.Dockerfile` | 3000 | `NUXT_PUBLIC_API_BASE=http://localhost:3001/api`, внутренний `NUXT_API_BASE_INTERNAL=http://api:3001/api` |

Запуск (API автоматически применяет миграции перед стартом) и демо-данные:

```bash
docker compose up --build -d
# Только для одноразовой локальной БД; seed удаляет прежние демо-данные:
docker compose exec -e ALLOW_DEMO_SEED=true api pnpm --filter @anime-pizza/api prisma:seed
```

Проверка конфигурации без запуска: `docker compose config`
(на момент среза — зелёная). Финальный compose lifecycle E2E — 1/1
(лог `/tmp/anime-pizza-compose-e2e.log`): стек healthy,
`/api/health/ready` 200, Web/OpenAPI/Swagger/BPMN XML 200,
8 миграций, 60 продуктов после seed.

### macOS + Colima (buildx entitlements workaround)

На macOS ARM64 (Colima) `docker compose build` может упираться в
ограничения доступа buildx к файловой системе (entitlements), особенно
при путях с NFC/NFD-нормализацией Unicode (например, кириллические
каталоги). Основной способ остаётся `docker compose up --build`; если
сборка падает на доступе к контексту, workaround:

```bash
# 1. Получить bake-файл из compose
docker compose build --print > /tmp/anime-pizza-bake.json

# 2. Явно разрешить buildx чтение контекста в обеих Unicode-нормализациях.
#    Если путь уже только ASCII, достаточно одного --allow=fs.read="$(pwd)".
normalized_path=$(python3 -c 'import os, unicodedata; print(unicodedata.normalize("NFC", os.getcwd()))')
docker buildx bake -f /tmp/anime-pizza-bake.json \
  --allow="fs.read=$PWD" \
  --allow="fs.read=$normalized_path" \
  --load
```

Образы проверены на arm64 (USER node); amd64-сборка не проверялась.

URL в compose-режиме совпадают с dev: web — http://localhost:3000,
API — http://localhost:3001/api, PostgreSQL с хоста — `localhost:55432`.

## 3. CI (GitHub Actions)

`.github/workflows/ci.yml` (push в `main`, PR; Node 24.21.0, pnpm 10.34.9,
PostgreSQL 16.11-alpine как service):

1. `pnpm install --frozen-lockfile`
2. Сборка `contracts` и `shared`, `prisma generate`
3. `pnpm typecheck`
4. `pnpm test` (unit)
5. `pnpm --filter @anime-pizza/api prisma:deploy`
6. `pnpm test:integration`
7. `pnpm build`

Actions закреплены по SHA; `permissions: contents: read`; секреты CI —
демо-значения, не для production.

## 4. Что НЕ сделано (честно)

- Production-деплой на внешний сервер не выполнялся и не проверялся.
- Docker-образы проверены только на arm64 (Colima); amd64 — нет.
- HTTPS/TLS, reverse proxy, секрет-менеджер, бэкапы БД — вне скоупа проекта.
- Seed деструктивен: запускайте только с `ALLOW_DEMO_SEED=true` на
  одноразовой локальной БД; в production он заблокирован кодом.
