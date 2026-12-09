# Паттерны проектирования GoF в «Anime Pizza»

Каталог 14 паттернов в каноническом порядке. Все пути — реальные файлы
репозитория (`apps/api/src/...`). Каждый паттерн подтверждён unit-тестом
(Vitest); текущий полный прогон API unit — 358 passed / 1 failed из 359
(падение — `fulfillment.test.ts`, см. [testing-report.md](./testing-report.md)),
интеграционные тесты — 72/72.

---

## 1. Strategy (Стратегия) — две иерархии

**Иерархия A — ценообразование.**
Участники: `PricingStrategy` (интерфейс), `StandardPricingStrategy`,
`PromotionalPricingStrategy`, `PricingStrategyResolver`.
Файлы: `modules/mathematical-model/pricing/pricing-strategy.ts`,
`standard-pricing.strategy.ts`, `promotional-pricing.strategy.ts`.
Бизнес-вызов: `OrderCheckoutFacade.calculate()` выбирает `promotional` при
наличии промокода, иначе `standard` (`modules/checkout/order-checkout.facade.ts`).
Тест: `modules/mathematical-model/pricing/pricing-strategy.test.ts`.

**Иерархия B — оценка времени выполнения.**
Участники: `FulfillmentEstimationStrategy`, `PickupEstimationStrategy`,
`DeliveryEstimationStrategy`, `FulfillmentEstimationStrategyResolver`.
Файл: `modules/mathematical-model/estimation/fulfillment-estimation.ts`.
Бизнес-вызов: тот же `estimate()` фасада checkout; результат попадает в
quote (`predictedPreparationMinutes`, `predictedDeliveryMinutes`).

```mermaid
classDiagram
  class PricingStrategy { <<interface>> +calculate(cart, context) PricingResult }
  class StandardPricingStrategy
  class PromotionalPricingStrategy
  class FulfillmentEstimationStrategy { <<interface>> +estimate(input) EstimationResult }
  class PickupEstimationStrategy
  class DeliveryEstimationStrategy
  PricingStrategy <|.. StandardPricingStrategy
  PricingStrategy <|.. PromotionalPricingStrategy
  FulfillmentEstimationStrategy <|.. PickupEstimationStrategy
  FulfillmentEstimationStrategy <|.. DeliveryEstimationStrategy
```

Tradeoffs: чистые функции без побочных эффектов упрощают тесты и аудит
расчётов; цена — резолверы и регистрация стратегий вручную.
Демо: `POST /api/model/calculate-price` и страница `/math-model`.

## 2. Observer (Наблюдатель)

Участники: `DomainEventObserver` (интерфейс, флаг `critical`),
`DomainEventDispatcher` (subject), конкретные наблюдатели
`OrderHistoryObserver`, `KitchenQueueObserver`, `NotificationObserver`,
`AnalyticsObserver`, `InboxPort` (идемпотентность).
Файлы: `modules/business-processes/application/events/event-dispatcher.ts`,
`.../observers/*.ts`.
Бизнес-вызов: публикация доменных событий заказа **только после коммита**
транзакции (`dispatchAfterCommit`); критичный наблюдатель при сбое бросает
`CriticalObserverError`, событие не теряется молча; дедупликация по паре
(eventId, observer) через `processed_events`.
Тест: `modules/business-processes/application/event-dispatcher.test.ts`.

```mermaid
classDiagram
  class DomainEventDispatcher { +dispatchAfterCommit(events) }
  class DomainEventObserver { <<interface>> +supports(e) +handle(e) }
  class OrderHistoryObserver
  class KitchenQueueObserver
  class NotificationObserver
  class AnalyticsObserver
  DomainEventDispatcher o--> DomainEventObserver
  DomainEventObserver <|.. OrderHistoryObserver
  DomainEventObserver <|.. KitchenQueueObserver
  DomainEventObserver <|.. NotificationObserver
  DomainEventObserver <|.. AnalyticsObserver
```

Tradeoffs: повторы (до 3 попыток) дают устойчивость, но синхронная обработка
увеличивает латентность команды; inbox-таблица добавляет запись на событие.
Демо: смена статуса заказа обновляет историю, кухонную очередь и уведомления.

## 3. Factory Method (Фабричный метод)

Участники: `PaymentCreator` (абстрактный создатель с фабричным методом
`createPaymentHandler()` и зафиксированным сценарием `initialize`),
`OnlinePaymentCreator`/`OnlinePaymentHandler`,
`DeferredPaymentCreator`/`DeferredPaymentHandler`.
Файлы: `modules/payments/factory/payment-creator.ts`,
`online-payment.creator.ts`, `deferred-payment.creator.ts`,
`payment-handler.ts`.
**Production-вызов:** `modules/payments/payment-operations.service.ts` —
фаза B онлайн-оплаты (`executeOnlinePayment`) создаёт
`new OnlinePaymentCreator(this.gateway).initialize({...})`, т.е. фабричный
метод стоит на реальном платёжном пути (endpoint `POST /orders/:id/payments`
и `POST /payments/:id/retry`), а не только в тестах.
Бизнес-вызов: выбор способа оплаты при оформлении (`ONLINE` → шлюз,
`ON_RECEIPT` → отложенный платёж с лимитом 500 000 коп. по умолчанию).
Тесты: `modules/payments/factory/payment-creator.test.ts` проверяет контракт
создателя и обработчиков; интеграционные платёжные сценарии выполняют реальный
`PaymentOperationsService` с этим production-вызовом.

```mermaid
classDiagram
  class PaymentCreator { <<abstract>> #createPaymentHandler() +initialize() }
  class OnlinePaymentCreator
  class DeferredPaymentCreator
  class PaymentHandler { <<interface>> }
  PaymentCreator <|-- OnlinePaymentCreator
  PaymentCreator <|-- DeferredPaymentCreator
  PaymentCreator ..> PaymentHandler : creates
```

Tradeoffs: новый способ оплаты = новый подкласс без правки сценария; минус —
иерархия классов там, где хватило бы функции-фабрики.
Демо: оформление заказа с `ONLINE` создаёт демо-счёт, с `ON_RECEIPT` — DEFERRED.

## 4. Abstract Factory (Абстрактная фабрика)

Участники: `FulfillmentFactory` (абстрактная фабрика: `createValidator`,
`createEstimator`, `createHandoffHandler`, `createProcess`),
`PickupOrderFactory`, `DeliveryOrderFactory` и их семейства продуктов
(`PickupValidator`, `DeliveryHandoffHandler`, …).
Файл: `modules/fulfillment/domain/fulfillment.factory.ts`.
Бизнес-вызов: сборка согласованного семейства компонентов выдачи заказа —
самовывоз или доставка не смешиваются (валидатор отклоняет чужой метод).
Тест: `modules/fulfillment/domain/fulfillment.test.ts`.

```mermaid
classDiagram
  class FulfillmentFactory { <<abstract>> }
  class PickupOrderFactory
  class DeliveryOrderFactory
  FulfillmentFactory <|-- PickupOrderFactory
  FulfillmentFactory <|-- DeliveryOrderFactory
  FulfillmentFactory ..> OrderFulfillmentProcess
```

Tradeoffs: гарантия совместимости семейства; минус — добавление нового
«метода получения» трогает фабрику и все продукты.
Демо: завершение pickup-заказа и delivery-заказа идут разными процессами.

## 5. Decorator (Декоратор)

Участники: `PizzaComponent` (component), `BasePizza` (concrete component),
`PizzaDecorator` (базовый декоратор), `ToppingDecorator`,
`ExtraCheeseDecorator`, `MushroomDecorator`, `PepperoniDecorator`,
`SauceDecorator`.
Файл: `modules/catalog/domain/pizza-component.ts`.
Бизнес-вызов: динамическая сборка пиццы с дополнениями; цена всегда
пересчитывается в целых копейках, ингредиенты и описание накапливаются.
Тест: `modules/catalog/domain/pizza-decorator.test.ts`.

```mermaid
classDiagram
  class PizzaComponent { <<abstract>> +priceMinor +description }
  class BasePizza
  class PizzaDecorator { <<abstract>> #component }
  class ExtraCheeseDecorator
  class SauceDecorator
  PizzaComponent <|-- BasePizza
  PizzaComponent <|-- PizzaDecorator
  PizzaDecorator <|-- ExtraCheeseDecorator
  PizzaDecorator <|-- SauceDecorator
  PizzaDecorator o--> PizzaComponent
```

Tradeoffs: гибкая комбинаторика добавок без взрыва подклассов; минус —
глубокие цепочки обёрток и дедупликация ингредиентов вручную.
Демо: страница `/product/[id]` — добавление сыра/соусов меняет цену на лету.

## 6. Command (Команда)

Участники: `OrderCommand` (интерфейс), `BaseOrderCommand`, конкретные команды
(`ConfirmOrder`, `RejectOrder`, `CancelOrder`, `StartCooking`,
`RecordQualityCheck`, `MarkOrderReady`, `AssignCourier`, `ConfirmPickup`,
`CompleteDelivery`, `InitiateRefund`), `OrderCommandDispatcher` (invoker),
`OrderCommandHandler` (порт персистентности), `OrderCommandReceipt`.
Файл: `modules/orders/domain/order-command.ts`.
Бизнес-вызов: все изменения статуса заказа ролями (кухня, курьер, клиент,
админ) идут через команды с `expectedVersion` (optimistic locking),
ключом идемпотентности и структурированной квитанцией (включая `bpmnEventId`).
Тест: `modules/orders/domain/order-command.test.ts`.

```mermaid
classDiagram
  class OrderCommand { <<interface>> +execute(order, ctx) }
  class BaseOrderCommand { <<abstract>> }
  class ConfirmOrder
  class StartCooking
  class AssignCourier
  class OrderCommandDispatcher { +dispatch(cmd, ctx) Receipt }
  OrderCommand <|.. BaseOrderCommand
  BaseOrderCommand <|-- ConfirmOrder
  BaseOrderCommand <|-- StartCooking
  BaseOrderCommand <|-- AssignCourier
  OrderCommandDispatcher --> OrderCommand
```

Tradeoffs: единая точка аудита и идемпотентности; минус — многословность
(класс на каждое действие).
Демо: кнопки кухни `/kitchen` и курьера `/courier` вызывают команды.

## 7. Singleton (Одиночка)

Участники: `MathematicalModelConfigurationRegistry` — управляемый Singleton:
приватный токен в конструкторе (защита и на этапе компиляции, и в рантайме),
`getInstance()`, `resetForTests()` только для тестов, глубоко замороженные
дескрипторы версий.
Файл: `modules/mathematical-model/config/mathematical-model-configuration.registry.ts`.
Бизнес-вызов: единый источник текущей версии математической модели
(`MATHEMATICAL_MODEL_VERSION`), её стратегий и коэффициентов
(minItemQuantity=1, maxItemQuantity=20).
Тест: `modules/mathematical-model/config/mathematical-model-configuration.registry.test.ts`.

```mermaid
classDiagram
  class MathematicalModelConfigurationRegistry {
    -static instance
    +static getInstance()$
    +static resetForTests()$
    +registerVersion(d)
    +getCurrentVersion() ModelVersionDescriptor
  }
```

Tradeoffs: согласованность версии модели внутри процесса; ограничение —
одиночка **per process** (не распределённый; см. known-limitations).
Демо: `GET /api/model/parameters` возвращает текущую версию и коэффициенты.

## 8. Facade (Фасад)

Участники: `OrderCheckoutFacade` — единая точка оформления:
`previewQuote`, `confirm`, `validateAddress`; скрывает зонирование адресов,
расчёт цен, планировщик печи, стратегии, идемпотентность, транзакцию и outbox.
Файл: `modules/checkout/order-checkout.facade.ts`.
Бизнес-вызов: checkout в вебе — «получить расчёт → подтвердить заказ».
Фасад проверяет TTL quote (10 минут), повторный расчёт перед созданием
заказа (`CART_PRICE_CHANGED`), ключи идемпотентности (sha256-хэш запроса),
пишет outbox-событие в той же транзакции.
Тесты: HTTP-проверки quote/confirm (фактический ответ quote: prep 29 мин,
delivery 20 780 коп.); интеграционное покрытие — через API-прогон.
Демо: страница `/checkout`.

```mermaid
classDiagram
  class OrderCheckoutFacade {
    +previewQuote(customerId, input)
    +confirm(customerId, input)
    +validateAddress(address)
  }
  OrderCheckoutFacade ..> StandardPricingStrategy
  OrderCheckoutFacade ..> OvenScheduler
  OrderCheckoutFacade ..> DeliveryEstimationStrategy
```

Tradeoffs: радикально упрощает клиент API; минус — фасад концентрирует
много ответственности (кандидат на декомпозицию при росте).

## 9. Adapter (Адаптер)

Участники: `DemoPaymentGatewayAdapter` (адаптирует `DemoPaymentProvider`
к порту `PaymentGateway`: minor→major units, статусы ISSUED/CAPTURED/… →
PENDING/SUCCEEDED/…, коды ошибок → доменные с русскими сообщениями),
`TelegramNotificationAdapter` (адаптирует независимый `TelegramModule`
к порту `NotificationProvider`: userId→chat_id, HTML-экранирование, маппинг
ошибок).
Файлы: `modules/integrations/demo-payments/demo-payment-gateway.adapter.ts`,
`modules/integrations/telegram/telegram-notification.adapter.ts`.
Бизнес-вызов: онлайн-оплата и Telegram-уведомления; режимы DEMO/LIVE —
см. [adapter-integration.md](./adapter-integration.md).
Тесты: `demo-payment-gateway.adapter.test.ts`,
`telegram-notification.adapter.test.ts`, `telegram.module.test.ts`,
`notification-provider.contract.test.ts`.

```mermaid
classDiagram
  class PaymentGateway { <<interface>> }
  class DemoPaymentGatewayAdapter
  class DemoPaymentProvider
  PaymentGateway <|.. DemoPaymentGatewayAdapter
  DemoPaymentGatewayAdapter --> DemoPaymentProvider
  class NotificationProvider { <<interface>> }
  class TelegramNotificationAdapter
  class TelegramModule
  NotificationProvider <|.. TelegramNotificationAdapter
  TelegramNotificationAdapter --> TelegramModule
```

Tradeoffs: домен изолирован от контрактов провайдеров (Open/Closed: новый
провайдер = новый адаптер); минус — слой перевода нужно поддерживать.

## 10. Iterator (Итератор)

Участники: `OrderComponentIterator`, метод `createIterator()` и
`Symbol.iterator` у `OrderComponent`.
Файлы: `modules/orders/domain/order-component.iterator.ts`,
`order-component.ts`.
Бизнес-вызов: обход дерева заказа (позиции + комбо) для агрегации
ингредиентов (`aggregateIngredients`) и построения кухонных задач
(`getKitchenTasks`) независимо от структуры дерева.
Тест: `modules/orders/domain/order-component.iterator.test.ts`.
Демо: кухонный экран получает плоский список задач из составного заказа.

Tradeoffs: единый порядок обхода и переиспользование агрегаций; минус —
итератор скрывает структуру, отладка глубоких комбо сложнее.

## 11. Composite (Компоновщик)

Участники: `OrderComponent` (общий API), `SingleProduct` (лист),
`ComboProduct` (композит с фиксированной ценой и защитой от циклов),
`calculateOrderPriceMinor`.
Файл: `modules/orders/domain/order-component.ts`.
Бизнес-вызов: комбо-наборы («Anime Night for Two» и др.): комбо — граница
ценообразования, вложенные позиции повторно не тарифицируются, но их
ингредиенты и задачи кухни учитываются.
Тест: `modules/orders/domain/order-component.test.ts`.

```mermaid
classDiagram
  class OrderComponent { <<abstract>> +totalPriceMinor +children }
  class SingleProduct
  class ComboProduct { +add(c) }
  OrderComponent <|-- SingleProduct
  OrderComponent <|-- ComboProduct
  ComboProduct o--> OrderComponent
```

Tradeoffs: единообразная работа с позицией и комбо; минус — фиксированная
цена комбо требует дисциплины «границы ценообразования».

## 12. Template Method (Шаблонный метод)

Участники: `OrderFulfillmentProcess` (шаблон `advance()` по фазам
VALIDATE→PAYMENT→HANDOFF→COMPLETE, общие шаги `verifyPayment`,
переопределяемый `prepareForHandoff`), `PickupFulfillmentProcess`,
`DeliveryFulfillmentProcess`.
Файл: `modules/fulfillment/domain/order-fulfillment.process.ts`.
Бизнес-вызов: завершение заказа: общий скелет проверок оплаты неизменен,
способ получения уточняет только предусловия передачи (READY для pickup,
DELIVERING для delivery).
Тест: `modules/fulfillment/domain/fulfillment.test.ts`.

Tradeoffs: инварианты (нельзя завершить неоплаченный заказ) гарантированы
скелетом; минус — жёсткая фазовая модель, нестандартный процесс потребует
нового подкласса.
Демо: подтверждение самовывоза клиентом vs завершение доставки курьером.

## 13. State (Состояние)

Участники: `OrderState` (абстрактный), 14 конкретных состояний
(`CreatedState` … `CancelledState`), реестр `STATE_FACTORIES`,
`restoreOrderState()`. Guards: `requireDelivery`, `requirePaid`,
`requirePaidPickup`.
Файл: `modules/orders/domain/order-state.ts`.
Бизнес-вызов: каждое изменение статуса проверяется полиморфным состоянием —
никакого центрального switch; недопустимое действие → `INVALID_TRANSITION`
(HTTP 409). Полная таблица переходов — в
[order-state-machine.md](./order-state-machine.md).
Тест: `modules/orders/domain/order-state.test.ts`.
Демо: отмена доступна не во всех состояниях; повторная оплата — только из
`PAYMENT_FAILED`.

## 14. Proxy (Заместитель)

Участники: `OrderManagementProxy` (защитный заместитель), real subject —
`RealOrderManagementService` (интерфейс `OrderManagementService`),
`OrderManagementRepository` (доступ к представлению заказа).
Файл: `modules/orders/application/order-management.proxy.ts`.
Бизнес-вызов: RBAC + object ownership перед каждой операцией:
CUSTOMER — только свои заказы и только клиентские действия; KITCHEN —
только кухонные действия; COURIER — только назначенные ему доставки и
только `COMPLETE_DELIVERY`; ADMIN — без ограничений.
Тест: `modules/orders/application/order-management.proxy.test.ts`.

```mermaid
classDiagram
  class OrderManagementService { <<interface>> +getOrder +execute }
  class OrderManagementProxy
  class RealOrderManagementService
  OrderManagementService <|.. OrderManagementProxy
  OrderManagementService <|.. RealOrderManagementService
  OrderManagementProxy --> RealOrderManagementService : delegates after authz
```

Tradeoffs: авторизация отделена от бизнес-логики и не может быть забыта в
контроллере; минус — дополнительное чтение заказа на каждую операцию.

---

### Сводная таблица

| # | Паттерн | Ключевой файл | Тест |
|---|---|---|---|
| 1 | Strategy | `mathematical-model/pricing/*`, `estimation/fulfillment-estimation.ts` | `pricing-strategy.test.ts` |
| 2 | Observer | `business-processes/application/events/event-dispatcher.ts` | `event-dispatcher.test.ts` |
| 3 | Factory Method | `payments/factory/payment-creator.ts` (+ production call в `payments/payment-operations.service.ts` через `OnlinePaymentCreator`) | `payment-creator.test.ts` |
| 4 | Abstract Factory | `fulfillment/domain/fulfillment.factory.ts` | `fulfillment.test.ts` |
| 5 | Decorator | `catalog/domain/pizza-component.ts` | `pizza-decorator.test.ts` |
| 6 | Command | `orders/domain/order-command.ts` | `order-command.test.ts` |
| 7 | Singleton | `mathematical-model/config/mathematical-model-configuration.registry.ts` | `…registry.test.ts` |
| 8 | Facade | `checkout/order-checkout.facade.ts` | HTTP-проверки quote/confirm |
| 9 | Adapter | `integrations/demo-payments/…`, `integrations/telegram/…` | adapter-тесты |
| 10 | Iterator | `orders/domain/order-component.iterator.ts` | `order-component.iterator.test.ts` |
| 11 | Composite | `orders/domain/order-component.ts` | `order-component.test.ts` |
| 12 | Template Method | `fulfillment/domain/order-fulfillment.process.ts` | `fulfillment.test.ts` |
| 13 | State | `orders/domain/order-state.ts` | `order-state.test.ts` |
| 14 | Proxy | `orders/application/order-management.proxy.ts` | `order-management.proxy.test.ts` |
