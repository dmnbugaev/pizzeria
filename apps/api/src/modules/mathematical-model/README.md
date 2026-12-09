# Математическое ядро Anime Pizza (`mathematical-model`)

Чистое, тестируемое ядро расчётов без БД и без NestJS-зависимостей.
Все денежные суммы — целые копейки (minor units), арифметика — через
`@anime-pizza/shared` (`assertMinorUnits`, `multiplyMinorUnits`,
`multiplyCoefficient`, `percentageOfMinorUnits`). Интеграция с Nest
(controller/module) выполняется отдельно интегратором.

## Формулы

### Ценообразование
- Цена единицы: `U = B·K + D + Σ Aᵢ` (B — базовая цена, K — коэффициент размера,
  D — доплата за тесто, Aᵢ — цены доп. ингредиентов).
- Позиция: `P = q·U`. Корзина: `C = Σ Pᵢ`.
- Скидка `S` — сумма последовательно применённых акций (percent / fixed /
  product / combo) к остатку суммы; инвариант `S ≤ C`.
- Доставка: `delivery = base + round(d·rate)`, либо `0` для самовывоза,
  либо `0` при `max(0, C − S) ≥ freeThreshold` (порог применяется ПОСЛЕ скидок).
- Итог: `F = max(0, C − S) + delivery`.

### Время выполнения заказа
`T = T_confirm + T_queue + T_prepare + T_quality + T_pack + T_fulfillment`,
где `T_queue = queueLength · perQueueItemMinutes`.
- Pickup: `T_fulfillment = 0`.
- Delivery: `T_fulfillment = courierWait + handoff + ⌈60·d / v⌉ + customerHandoff`,
  `v > 0` (иначе `INVALID_SPEED`).

### Планирование производства
Детерминированный «earliest available»: для каждой позиции фазы
PREP → OVEN → QUALITY → PACK назначаются на самый ранний слот ресурса
с учётом ёмкости (конкурентных задач < capacity). Подготовка и выпечка —
разные ресурсы, поэтому позиции конвейерно параллельны. Кандидаты старта —
`startMinute` и моменты освобождения ресурсов; при равенстве — лексикографический
порядок id. Результат воспроизводим бит-в-бит (historical snapshot consistency).

### Точность прогноза
Для записей `(actualᵢ, forecastᵢ)`: `eᵢ = actualᵢ − forecastᵢ`,
`MAE = mean(|eᵢ|)`, `RMSE = √(mean(eᵢ²))`, `Bias = mean(eᵢ)`
(Bias > 0 — систематическое занижение прогноза). Пустой набор →
`FORECAST_EMPTY_DATASET`.

## Карта классов

| Файл | Классы / функции | Назначение |
|---|---|---|
| `errors.ts` | `MathematicalModelError` + наследники | Доменные ошибки с русскими сообщениями и стабильными кодами |
| `types.ts` | `PricingCartItem`, `Promotion`, `PricingContext`, `PricingResult`, `PricingBreakdown` | Типы модели, константы `MATHEMATICAL_MODEL_VERSION`, лимиты количества |
| `pricing/pricing-strategy.ts` | `PricingStrategy` (interface), `PricingStrategyResolver`, `unitPriceMinor`, `linePriceMinor`, `cartSubtotalMinor`, `deliveryCostMinor` | Контракт стратегии, резолвер по имени, базовые формулы |
| `pricing/standard-pricing.strategy.ts` | `StandardPricingStrategy` | Расчёт без скидок |
| `pricing/promotional-pricing.strategy.ts` | `PromotionalPricingStrategy` | Акции PERCENT/FIXED/PRODUCT/COMBO, `UNSUPPORTED_PROMOTION` |
| `delivery/delivery-zone-directory.ts` | `LocalDeliveryZoneDirectory`, `DeliveryZone` | Проверка зоны доставки по расстоянию (`ZONE_NOT_FOUND`, `ZONE_INACTIVE`, …) |
| `scheduling/oven-scheduler.ts` | `OvenScheduler`, `earliestSlot` | Capacity-aware расписание, обработка недоступных ресурсов |
| `estimation/fulfillment-estimation.ts` | `FulfillmentEstimationStrategy`, `PickupEstimationStrategy`, `DeliveryEstimationStrategy`, `FulfillmentEstimationStrategyResolver` | Оценка времени до получения заказа |
| `forecast/forecast-accuracy.ts` | `computeForecastAccuracy` | MAE / RMSE / Bias |
| `config/mathematical-model-configuration.registry.ts` | `MathematicalModelConfigurationRegistry` | Контролируемый Singleton, immutable-версии, `resetForTests()` только для тестов |
| `simulation/parameter-sweeps.ts` | `sweepCostByQuantity`, `sweepDeliveryByDistance`, `sweepLoadByQueueSize`, `sweepCostBySizeCoefficient`, `sweepCostByIngredientCount` | Прогоны параметров для графиков |

## Граничные случаи (покрыты тестами)

Пустая корзина, количество 0/21/нецелое/отрицательное, отрицательные цены,
нулевое и отрицательное расстояние, скидка ≥ subtotal, порог бесплатной
доставки ровно на границе, неподдерживаемая акция, недоступные/нулевые
ёмкости ресурсов, большая очередь, параллельный конвейер, пустой набор
прогнозов, округление копеек и воспроизводимость исторических снапшотов.
