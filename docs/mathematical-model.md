# Математическая модель «Anime Pizza»

Модуль: `apps/api/src/modules/mathematical-model/`. Все денежные величины —
целые копейки (`minor units`), все времена — минуты. Расчёты покрыты
модульными тестами pricing, scheduling, estimation и accuracy; актуальный
результат общего прогона приведён в testing-report.md.

## 1. Единицы и округление

| Величина | Единица | Тип | Правило |
|---|---|---|---|
| Цены, скидки, сборы | копейки | целые (`Int`) | `assertMinorUnits`: неотрицательное safe integer |
| Коэффициенты (размер, ставки) | безразмерные | float | `multiplyCoefficient` → `Math.round` к копейкам |
| Проценты акций | доля 0..1 | float | `percentageOfMinorUnits` → `Math.round`, не больше остатка |
| Время | минуты | целые | `Math.ceil` для времени в пути |
| Расстояние | км | float ≥ 0 | валидация конечности |

Арифметика денег — только через `packages/shared/src/money.ts`
(`addMinorUnits`, `multiplyMinorUnits`, `multiplyCoefficient`,
`percentageOfMinorUnits`, `formatRub`); переполнение safe integer — ошибка.

## 2. Ценообразование (Strategy, иерархия A)

Формулы (файл `pricing/pricing-strategy.ts`):

- Цена единицы: `U = round(B × K) + D + ΣA` — базовая цена × коэффициент
  размера + надбавка теста + дополнения.
- Позиция: `P = q × U`; сумма корзины: `C = ΣP`.
- Доставка: `delivery = 0` для самовывоза; `0`, если сумма **после скидок**
  ≥ порога зоны; иначе `base + round(d × rate)`.

**StandardPricingStrategy**: `F = C + delivery`, скидки не применяются.
**PromotionalPricingStrategy**: акции применяются последовательно к остатку:
`S = Σ s_i`, `F = max(0, C − S) + delivery`. Типы акций: `PERCENT`
(доля от остатка), `FIXED`, `PRODUCT` (доля от суммы позиций продукта),
`COMBO` (фикс, если все продукты набора в корзине). Инвариант:
скидка не может превысить сумму корзины.

Каждый расчёт возвращает `breakdown`: входы, промежуточные значения
(subtotal/discount/payable/delivery/total), допущения и `modelVersion`.

## 3. Планировщик печи (OvenScheduler)

Файл: `scheduling/oven-scheduler.ts`. Детерминированный планировщик
«как можно раньше» (earliest-start) по станциям `PREP → OVEN → QUALITY → PACK`:

- ресурс имеет ёмкость `capacity ≥ 1` и признак доступности;
- старт фазы — минимальная минута, где на контрольных точках число
  параллельных задач < capacity (полуинтервалы `[s, e)`, касание границами
  не конфликт);
- при равенстве времён ресурсы перебираются лексикографически по id —
  одинаковый вход всегда даёт одинаковое расписание;
- выход: фазы по позициям, `makespanMinutes`, `queueLength`.

Интеграция: `OrderCheckoutFacade.estimate()` строит задачи из снапшотов
позиций (prep 7 мин, bake 12 мин на пиццу) и учитывает активные
`kitchen_tasks` БД как занятые интервалы.

## 4. Оценка времени выполнения (Strategy, иерархия B)

Файл: `estimation/fulfillment-estimation.ts`.

`T = T_confirm + T_queue + T_prepare + T_quality + T_pack + T_fulfillment`,
где `T_queue = queueLength × perQueueItemMinutes`.

- **PickupEstimationStrategy**: `T_fulfillment = 0`.
- **DeliveryEstimationStrategy**:
  `T_fulfillment = courierWait + handoff + ceil(60 × d / v) + customerHandoff`,
  `v > 0` — скорость курьера (в checkout по умолчанию 25 км/ч,
  ожидание 5 мин, передачи 2 и 3 мин).

Результат включает `components`, `strategy`, `modelVersion` и допущения.

## 5. Точность прогнозов

Файл: `forecast/forecast-accuracy.ts`. Для пар (actual, forecast):
`e_i = actual_i − forecast_i`; `MAE = mean(|e_i|)`;
`RMSE = sqrt(mean(e_i²))`; `Bias = mean(e_i)` (> 0 — систематическое
занижение). Пустой набор — ошибка `FORECAST_EMPTY_DATASET`.

**Фактический замер** (сообщён по результатам прогона на данных БД):
`N = 171` запись, `MAE = 11.596` мин, `RMSE = 14.150` мин. Методика сбора
фактических времён — см. [model-assumptions.md](./model-assumptions.md).

## 6. Снапшоты и воспроизводимость

- Каждый quote сохраняет `pricingSnapshot` (входы, промежуточные значения,
  стратегия, версия модели, зона, расписание, оценка) — таблица
  `checkout_quotes`.
- Каждый заказ сохраняет `OrderCalculationSnapshot` (input/output) и
  `OrderTimePrediction` (прогнозы времени + features) — воспроизводимость
  расчёта и последующая оценка точности.
- Перед созданием заказа расчёт повторяется; расхождение итога или версии
  корзины → `CART_PRICE_CHANGED` (ADR-004: TTL quote 10 минут).

## 7. Симуляция и HTTP-доступ

Эндпоинты (`mathematical-model.controller.ts`, префикс `/api/model`):
`POST /calculate-price`, `POST /estimate-fulfillment`, `POST /simulate`
(параметрические прогоны `simulation/parameter-sweeps.ts`),
`GET /parameters`, `GET /accuracy`.

**Фактический HTTP-замер** (сообщён интегратором): quote через HTTP вернул
ожидаемое приготовление **29 минут** и стоимость доставки **20 780 коп.**
(зона «Центр»: base 14 900 + round(1.2 × 4 900) = 20 780 коп., что
соответствует формуле §2). Тесты: `parameter-sweeps.test.ts`,
`forecast-accuracy.test.ts`, `oven-scheduler.test.ts`,
`delivery-zone-directory.test.ts`, `pricing-strategy.test.ts`,
`fulfillment-estimation.test.ts`, `mathematical-model-configuration.registry.test.ts`.

## 8. Версии модели (Singleton-реестр)

`MathematicalModelConfigurationRegistry` (per-process Singleton) хранит
версии модели: текущая — `MATHEMATICAL_MODEL_VERSION`, стратегия ценообразования
по умолчанию `promotional`, оценки `pickup-estimation`/`delivery-estimation`,
коэффициенты `minItemQuantity=1`, `maxItemQuantity=20`. В БД версии
отражаются таблицами `mathematical_model_configurations` / `mathematical_model_versions`.
