# REST API «Anime Pizza»

Базовый префикс локального сервера: `http://localhost:3001/api`.
Полная машиночитаемая спецификация формируется из NestJS-контроллеров:

- Swagger UI: `http://localhost:3001/api/docs`;
- OpenAPI JSON: `http://localhost:3001/api/docs-json`.

Спецификация является основным перечнем параметров и схем ответов. Ниже —
карта модулей и сквозные правила, а не дублирование всех схем вручную.

## Общие правила

- JSON и идентификаторы UUID; денежные суммы — целые копейки, валюта `RUB`.
- Времена в API — ISO 8601 в UTC; интерфейс отображает Europe/Moscow.
- Access JWT передаётся как `Authorization: Bearer <token>`. Refresh-токен
  находится в httpOnly-cookie и ротируется через `POST /auth/refresh`.
- Критические операции принимают UUID в `Idempotency-Key` либо одноимённом
  поле тела, как указано в OpenAPI. Повтор с тем же содержимым возвращает
  сохранённый результат; другой payload с тем же ключом отклоняется.
- Изменения заказа используют `expectedVersion`; устаревшая версия даёт
  `RESOURCE_CONFLICT` и HTTP 409.
- Онлайн-оплата может вернуть `paymentStatus: PENDING`: это не отказ. Повторный
  запрос оплаты сверяет ту же `PaymentAttempt` и provider key; промежуточный
  ответ не кэшируется как окончательный и не создаёт новый инвойс.
- Клиент получает только свои заказы, курьер — назначенные доставки.
  Административные и кухонные маршруты требуют соответствующей роли.

## Карта маршрутов

| Модуль | Основные маршруты относительно `/api` |
|---|---|
| Состояние | `GET /health`, `GET /health/ready` |
| Аутентификация | `POST /auth/register`, `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout`, `GET /auth/me` |
| Каталог | `GET /products`, `GET /products/:id`, `POST /products/:id/price`, `GET /categories`, `GET /ingredients`, `GET /pizza-options`, `GET /combos` |
| Корзина | `GET /cart`, `DELETE /cart`, `POST /cart/items`, `PATCH /cart/items/:id`, `DELETE /cart/items/:id` |
| Оформление | `POST /checkout/quote`, `POST /checkout/validate-address`, `POST /checkout/confirm` |
| Заказы клиента | `GET /orders`, `GET /orders/:id`, `GET /orders/:id/history`, `GET /orders/:id/process-events`, `POST /orders/:id/cancel`, `POST /orders/:id/repeat` |
| Платежи | `POST /orders/:id/payments`, `POST /payments/:id/retry`, `POST /orders/:id/collect-payment`, `POST /admin/orders/:id/refund` |
| Администрирование заказов | `GET /admin/orders`, `POST /admin/orders/:id/confirm`, `reject`, `resolve-problem`, `confirm-pickup`, `assign-courier` |
| Кухня | `GET /kitchen/orders`, `GET /kitchen/queue`, `GET /kitchen/resources`, специализированные `POST /kitchen/orders/:id/accept`, `start`, `complete-cooking`, `quality-check`, `report-problem`, `package`, `ready`; общий `transition` |
| Курьер | `GET /courier/deliveries`, `POST /courier/deliveries/:id/confirm-feasibility`, `complete`, `report-failure`; совместимый канал `/delivery/*` |
| Уведомления | `GET /notifications`, `POST /notifications/:id/read`, `GET /events` |
| Математическая модель | `POST /model/calculate-price`, `POST /model/estimate-fulfillment`, `POST /model/simulate`, `GET /model/parameters`, `GET /model/accuracy`, `POST /math-model/calculate` |
| Бизнес-процессы | `GET /processes`, `GET /processes/:id`, `GET /processes/:id/xml`, `GET /processes/events` |
| Административный CRUD | `/admin-management/catalog/*`, `/admin-management/promotions`, `/admin-management/logistics/*`, `/admin-management/model-parameters`, `/admin-management/orders` |
| Аналитика | `GET /admin/dashboard`, `GET /admin/analytics/orders`, `revenue`, `kitchen`, `delivery`, `predictions` |
| События заказа | `GET /orders/:id/events` — авторизованный SSE-поток с ресинхронизацией |

## Ошибки

Единый фильтр `apps/api/src/common/api-exception.filter.ts` возвращает:

```json
{
  "code": "INVALID_ORDER_TRANSITION",
  "message": "Это действие недоступно в текущем состоянии заказа.",
  "requestId": "идентификатор запроса",
  "details": {}
}
```

`details` необязателен и используется для ошибок полей. Сообщения для
пользователя — на русском; stack trace и инфраструктурные секреты в ответ
не попадают. Основные статусы: 400 — валидация, 401 — аутентификация,
403 — доступ, 404 — ресурс не найден или скрыт правилом владения,
409 — конфликт состояния/версии, 422 — доменный отказ, 500 — внутренняя ошибка.

Доменные коды включают `INVALID_CONTACT_DATA`, `PRODUCT_UNAVAILABLE`,
`INVALID_PRODUCT_CONFIGURATION`, `DELIVERY_ZONE_UNAVAILABLE`,
`CART_PRICE_CHANGED`, `INVALID_ORDER_TRANSITION`, `PAYMENT_FAILED`,
`REFUND_ALREADY_PROCESSED`, `ACCESS_DENIED` и `RESOURCE_CONFLICT`.

## Проверка контракта

Изменения контракта проверяются `apps/api/test/integration/*.test.ts` и
Playwright-сценариями `apps/web/e2e/*.spec.ts`. Фактические результаты и
незакрытые проверки перечислены в [testing-report.md](./testing-report.md).
