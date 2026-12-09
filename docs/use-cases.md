# Use Cases «Anime Pizza»

Четыре роли: CUSTOMER, ADMIN, KITCHEN, COURIER. Альтернативные и
исключительные потоки согласованы с BPMN-диаграммами (SRC-BPMN1 — оформление
и обработка заказа, SRC-BPMN2 — приготовление и выполнение) и с машиной состояний
([order-state-machine.md](./order-state-machine.md)).

## UC-C1. Оформление и оплата заказа (CUSTOMER)

Основной поток:
1. Клиент добавляет позиции в корзину (`/catalog`, `/product/[id]`, `/cart`).
2. На `/checkout` выбирает способ получения (PICKUP/DELIVERY), вводит
   контакты и (для доставки) адрес; при необходимости — промокод.
3. Система возвращает quote: суммы, скидки, доставка, прогноз времени
   (TTL 10 минут).
4. Клиент подтверждает, выбирает оплату (ONLINE/ON_RECEIPT).
5. Система создаёт заказ (CREATED → PENDING_PAYMENT или
   PENDING_CONFIRMATION), пишет историю и outbox-событие.
6. При ONLINE клиент оплачивает через демо-шлюз → PENDING_CONFIRMATION.

Альтернативы:
- 3a. Адрес вне зон доставки → предлагается самовывоз.
- 3b. Промокод недействителен/истёк → ошибка валидации, расчёт без акции.
- 4a. Quote истёк (> 10 мин) или цена изменилась → `CART_PRICE_CHANGED`,
  повторный расчёт и явное подтверждение новой суммы.
- 6a. Оплата отклонена → PAYMENT_FAILED; доступен RETRY_PAYMENT или отмена.
- 6b. Повторный запрос подтверждения с тем же ключом идемпотентности →
  возвращается исходный результат без дубликата заказа.

## UC-C2. Отслеживание заказа (CUSTOMER)

Основной поток: страница `/orders/[id]`, статус обновляется через SSE
(fetch-based) без перезагрузки; доступна история переходов.
Альтернативы: 2a. Обрыв SSE → переподключение; 2b. Попытка открыть чужой
заказ → 403/404 (Proxy).

## UC-C3. Отмена заказа (CUSTOMER)

Отмена доступна из CREATED, PENDING_PAYMENT, PAYMENT_FAILED,
PENDING_CONFIRMATION, CONFIRMED, COOKING, QUALITY_CHECK, PACKAGING, READY,
DELIVERING (см. таблицу переходов); после COMPLETED — только возврат
(INITIATE_REFUND, админ/поддержка).

## UC-K1. Обработка заказа на кухне (KITCHEN)

Основной поток: очередь на `/kitchen` (SSE) → CONFIRMED → START_COOKING →
COOKING → COMPLETE_COOKING → QUALITY_CHECK → QUALITY_PASSED → PACKAGING →
MARK_READY → READY.
Альтернативы:
- 3a. QUALITY_FAILED → возврат в COOKING (переделка).
- 4a. RAISE_ISSUE (проблема с ингредиентами/качеством) →
  REQUIRES_RESOLUTION; RESOLVE_ISSUE → CONFIRMED (повторная работа).
- 5a. Операция со устаревшей версией заказа → 409, экран обновляется.

## UC-D1. Доставка заказа (COURIER)

Основной поток: админ назначает курьера (READY + ASSIGN_COURIER →
DELIVERING, создаётся запись доставки); курьер на `/courier` видит только
свои доставки; после вручения — COMPLETE_DELIVERY → COMPLETED
(только при PAID).
Альтернативы: 2a. Курьер не назначен на заказ → 403 (Proxy);
2b. Оплата ON_RECEIPT не подтверждена → завершение запрещено.

## UC-A1. Управление меню (ADMIN)

Основной поток (BPMN2): изменение категорий/продуктов/цен/доступности,
размеров пицц (множитель bps), теста (надбавка), ингредиентов.
Альтернативы: 2a. Продукт в активных заказах — изменения влияют только на
новые quote (снапшоты заказов неизменны).

## UC-A2. Управление промоакциями (ADMIN)

Создание/остановка акций (PERCENTAGE/FIXED_AMOUNT/FREE_DELIVERY), правила
с порогами; акция действует в окне startsAt..endsAt. Альтернатива: истёкшая
акция отклоняется при расчёте quote.

## UC-A3. Мониторинг и аналитика (ADMIN)

Дашборд `/admin`: заказы по статусам, метрики точности прогнозов
(`GET /api/model/accuracy`), просмотр BPMN-процессов (`/processes`).
Альтернатива: назначение курьера вручную из очереди READY.

## Матрица «роль → доступные действия заказа»

| Действие | CUSTOMER | KITCHEN | COURIER | ADMIN |
|---|---|---|---|---|
| REQUEST_PAYMENT / RETRY_PAYMENT / SUBMIT_FOR_CONFIRMATION | ✓ (свой) | — | — | ✓ |
| CANCEL | ✓ (свой) | ✓ | — | ✓ |
| CONFIRM_PICKUP | ✓ (свой, READY, PAID) | — | — | ✓ |
| CONFIRM / REJECT | — | — | — | ✓ |
| START_COOKING / COMPLETE_COOKING / QUALITY_* / RAISE_ISSUE / MARK_READY | — | ✓ | — | ✓ |
| ASSIGN_COURIER | — | — | — | ✓ |
| COMPLETE_DELIVERY | — | — | ✓ (назначенный) | ✓ |
| INITIATE_REFUND | — | — | — | ✓ |

Матрица реализована в `order-management.proxy.ts` и таблице правил
`order-state.ts`.
