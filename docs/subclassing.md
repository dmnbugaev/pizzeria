# Иерархии наследования

Документ описывает четыре реальные иерархии классов. Все пути — фактические
файлы репозитория. Тесты — Vitest; актуальные результаты общего прогона и
открытое несвязанное падение приведены в testing-report.md.

## 1. Product → Pizza / Drink / Snack / Dessert

Файл: `apps/api/src/modules/catalog/domain/product.ts`.
Тест: `apps/api/src/modules/catalog/domain/product.test.ts`.

Абстрактный `Product<TConfig>` валидирует общие поля (id, name, description,
целая неотрицательная цена в копейках, непустые ингредиенты), замораживает
конфиг и объявляет абстрактные `productType` и `fulfillment`.

| Подкласс | Специфичная валидация | Маршрутизация (`fulfillment`) |
|---|---|---|
| `Pizza` | ≥ 1 ингредиент, `bakeMinutes` — положительное целое | станция `OVEN`, инструкция выпечки с размером/тестом |
| `Drink` | `volumeMillilitres` — положительное целое | станция `DRINKS`, температура/газация |
| `Snack` | при `heatingRequired` обязателен `heatingMinutes > 0` | `KITCHEN` (разогрев) или `PACKING` |
| `Dessert` | `portionGrams` — положительное целое | станция `DESSERTS`, холодильник/комнатная температура |

```mermaid
classDiagram
  class Product~TConfig~ { <<abstract>> +priceMinor +abstract productType +abstract fulfillment }
  class Pizza { +size +dough }
  class Drink { }
  class Snack { }
  class Dessert { }
  Product <|-- Pizza
  Product <|-- Drink
  Product <|-- Snack
  Product <|-- Dessert
```

Назначение: каждый тип товара сам определяет, на какую станцию кухни он
уходит и какую инструкцию видит повар; инварианты цены и конфига
гарантированы базовым классом.

## 2. PaymentCreator → Online / Deferred

Файлы: `apps/api/src/modules/payments/factory/payment-creator.ts`,
`online-payment.creator.ts`, `deferred-payment.creator.ts`.
Тест: `apps/api/src/modules/payments/factory/payment-creator.test.ts`.

`PaymentCreator` фиксирует сценарий инициализации платежа
(валидация → создание обработчика → prepare → execute → хук `onInitialized`)
и общую валидацию команды (целые копейки > 0, валюта RUB, обязательные
идентификаторы и ключ идемпотентности). Подклассы реализуют только
фабричный метод `createPaymentHandler()`:

- `OnlinePaymentCreator` — обработчик через платёжный шлюз
  (`createPayment` + контрольный `verifyPayment` для промежуточных статусов);
- `DeferredPaymentCreator` — оплата при получении без обращения к шлюзу,
  лимит по умолчанию 500 000 коп.

## 3. OrderFulfillmentProcess → Pickup / Delivery

Файл: `apps/api/src/modules/fulfillment/domain/order-fulfillment.process.ts`.
Тест: `apps/api/src/modules/fulfillment/domain/fulfillment.test.ts`.

Базовый `OrderFulfillmentProcess` реализует Template Method `advance()`
по фазам `VALIDATE → PAYMENT → HANDOFF → COMPLETE → FINISHED` с общими
инвариантами (`verifyPayment`: неоплаченный заказ не завершается).
Подклассы переопределяют только `prepareForHandoff`:

- `PickupFulfillmentProcess` — требует `fulfillmentMethod = PICKUP` и
  статус `READY`;
- `DeliveryFulfillmentProcess` — требует `fulfillmentMethod = DELIVERY` и
  статус `DELIVERING`.

Создание процессов — через Abstract Factory (`fulfillment.factory.ts`).

## 4. PizzaDecorator → ExtraCheese / Mushroom / Pepperoni / Sauce

Файл: `apps/api/src/modules/catalog/domain/pizza-component.ts`.
Тест: `apps/api/src/modules/catalog/domain/pizza-decorator.test.ts`.

`PizzaDecorator` (базовый декоратор над `PizzaComponent`) делегирует
описание/ингредиенты/конфиг оборачиваемому компоненту и добавляет цену
надбавки (всегда целые копейки, проверка safe integer):

- `ToppingDecorator` (абстрактный) — добавляет топпинг в ингредиенты и конфиг
  с дедупликацией;
- `ExtraCheeseDecorator` — «mozzarella» + счётчик порций сыра;
- `MushroomDecorator`, `PepperoniDecorator` — соответствующие топпинги;
- `SauceDecorator` — соус отдельного типа (наследуется напрямую от
  `PizzaDecorator`, меняет список соусов).

## Общие принципы иерархий

- Инварианты — в базовых классах, вариативность — в подклассах.
- Конфиги и результаты глубоко замораживаются (`Object.freeze`).
- Деньги — только целые копейки (`@anime-pizza/shared`, `money.ts`).
- Композиция поверх наследования там, где вариативность рантаймовая
  (Decorator, Strategy), наследование — где фиксированная таксономия
  (Product, PaymentCreator, FulfillmentProcess).
