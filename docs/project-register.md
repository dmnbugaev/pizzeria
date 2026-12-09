# Реестр проекта «Anime Pizza»

Статус: **пригоден для локальной демонстрации и защиты; не
production-ready**. Реестр содержит только реальные вызовы Agent и
фактические проверки. Дата среза: 2026-12-09 (финальная волна).
Детали прогонов — в [testing-report.md](./testing-report.md), сводка —
в [final-report.md](./final-report.md).

## Текущие назначения

| Агент / модель | Зона ответственности | Статус | Доказательства / блокеры |
|---|---|---|---|
| Main integrator | Архитектура, контракты, API, интеграция | VERIFIED | Root typecheck (вкл. tsconfig.test) зелёный; API/Web builds успешны |
| database-engineer / k3.1-pro | Prisma schema, migrations, seed | VERIFIED | 8 миграций на чистую БД (compose lifecycle); seed 60 продуктов; защита `ALLOW_DEMO_SEED=true` |
| mathematical backend-engineer / k3 | Pricing, scheduling, estimation, accuracy | VERIFIED | Unit-тесты матмодели в зелёной части прогона 406/407 |
| patterns backend-engineer / k3.1-pro | 14 паттернов GoF, production-связка Factory Method | VERIFIED | 12/14 VERIFIED; PATTERN-004/012 IN_PROGRESS из-за падающего `fulfillment.test.ts` |
| integration-engineer / k3 | DemoPay, Telegram, idempotency, Observer, outbox | VERIFIED | Integration 72/72 (5/5 файлов), лог `/tmp/anime-pizza-integration-final.log` |
| frontend-engineer / k3-256k | Nuxt, дизайн-система, все роли | VERIFIED | Web unit 45/45; builds зелёные |
| QA / researcher | Integration HTTP/PostgreSQL | VERIFIED | 72/72 integration |
| deep-engineer / deep-engineer | Платёжные/возвратные гонки | VERIFIED | Replay/crash recovery/гонки покрыты integration-прогоном |
| backend security fixes / k3 | IDOR, DTO, courier path | VERIFIED | Security regression-тесты зелёные |
| e2e-engineer / k3-256k | Полные Playwright journeys | VERIFIED | Full E2E 32/32 (16 Chromium + 16 mobile) без initial failures/retry; lifecycle UI collect-payment 3/3 на проект; compose lifecycle 1/1 (`/tmp/anime-pizza-compose-e2e.log`) |
| ui-ux-engineer / k3.1-pro | Независимый visual/UX audit | VERIFIED | Реальный Chrome, 320/390/1280; BPMN zoom=1/start/fit; ограничения зафиксированы в known-limitations п. 14 |
| code-reviewer / k3.1-pro | Архитектура и паттерны | VERIFIED | Финансовые/integration-дефекты исправлены; 1 unit-падение открыто |
| security-engineer / architect | OWASP Top 10 passive review | VERIFIED | AP-01/AP-02 исправлены; 3 advisories задокументированы; secret-history scan 0 подозрительных записей |
| technical-writer / economy | README, testing-report, deployment, traceability, final-report | IMPLEMENTED | Финальная синхронизация по фактическим результатам |

## Открытые дефекты и задачи

1. **Unit-падение (не исправлено)**: `fulfillment.test.ts` ожидает
   `PAYMENT_FAILED`, получает `INVALID_ORDER_TRANSITION` (406/407).
2. **Dependency security**: 3 advisories (`pnpm audit --prod`): high Zod
   < 4.6.6 (GHSA-mrhx-c7xc-m3w5), 2 moderate minimatch
   (GHSA-g3hv-75wg-m249, GHSA-c859-jr93-m5j4); Zod 3 зафиксирован
   совместимостью с vee-validate.
3. **Coverage не измерялся**; 54 lint-warnings не разобраны.
4. **Не проверено**: production deploy, LIVE Telegram, реальные платежи,
   нагрузочные тесты, внешний пентест, amd64-сборка образов.

## Правила

- Статусы: `NOT_STARTED`, `IN_PROGRESS`, `IMPLEMENTED`, `VERIFIED`, `BLOCKED`.
- Не симулировать агентов или проверки. Каждый VERIFIED опирается на фактический результат.
- Изменение общих contracts, Prisma schema и AppModule координирует main integrator.
- Финансовые и security findings не закрываются документацией вместо исправления.
