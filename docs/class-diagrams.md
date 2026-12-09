# Диаграммы классов

Mermaid используется **только для UML-диаграмм классов** (концептуальная ER —
в нотации Чена, см. [er-model-chen.md](./er-model-chen.md)). Диаграммы
отражают реальные классы; полные описания паттернов — в
[design-patterns.md](./design-patterns.md).

## 1. Домен каталога (Product-иерархия + Decorator)

```mermaid
classDiagram
  class Product~TConfig~ {
    <<abstract>>
    #config TConfig
    +productType* ProductType
    +fulfillment* ProductFulfillment
    +priceMinor number
  }
  class Pizza { +size PizzaSize +dough PizzaDough }
  class Drink
  class Snack
  class Dessert
  Product <|-- Pizza
  Product <|-- Drink
  Product <|-- Snack
  Product <|-- Dessert

  class PizzaComponent {
    <<abstract>>
    +description* string
    +priceMinor* number
    +config* PizzaBuildConfig
  }
  class BasePizza
  class PizzaDecorator { <<abstract>> #component PizzaComponent #additionPriceMinor number }
  class ToppingDecorator { <<abstract>> }
  class ExtraCheeseDecorator
  class MushroomDecorator
  class PepperoniDecorator
  class SauceDecorator
  PizzaComponent <|-- BasePizza
  PizzaComponent <|-- PizzaDecorator
  PizzaDecorator <|-- ToppingDecorator
  ToppingDecorator <|-- ExtraCheeseDecorator
  ToppingDecorator <|-- MushroomDecorator
  ToppingDecorator <|-- PepperoniDecorator
  PizzaDecorator <|-- SauceDecorator
  PizzaDecorator o-- PizzaComponent
```

Файлы: `catalog/domain/product.ts`, `catalog/domain/pizza-component.ts`.

## 2. Домен заказа (Composite + Iterator + State + Command + Proxy)

```mermaid
classDiagram
  class OrderComponent {
    <<abstract>>
    +totalPriceMinor* number
    +children OrderComponent[]
    +createIterator() OrderComponentIterator
    +aggregateIngredients() IngredientQuantity[]
    +getKitchenTasks() KitchenTask[]
  }
  class SingleProduct { +product Product +quantity number }
  class ComboProduct { +fixedPriceMinor +add(c) this }
  OrderComponent <|-- SingleProduct
  OrderComponent <|-- ComboProduct
  ComboProduct o-- OrderComponent
  OrderComponent ..> OrderComponentIterator

  class OrderState {
    <<abstract>>
    +status OrderStatus
    +can(action) boolean
    +handle(action, view) TransitionDecision
  }
  class CreatedState
  class PendingPaymentState
  class ConfirmedState
  class CookingState
  class ReadyState
  class DeliveringState
  class CompletedState
  OrderState <|-- CreatedState
  OrderState <|-- PendingPaymentState
  OrderState <|-- ConfirmedState
  OrderState <|-- CookingState
  OrderState <|-- ReadyState
  OrderState <|-- DeliveringState
  OrderState <|-- CompletedState

  class OrderCommand { <<interface>> +execute(order, ctx) OrderTransition }
  class BaseOrderCommand { <<abstract>> }
  class ConfirmOrder
  class StartCooking
  class AssignCourier
  class CompleteDelivery
  class OrderCommandDispatcher { +dispatch(cmd, ctx) OrderCommandReceipt }
  OrderCommand <|.. BaseOrderCommand
  BaseOrderCommand <|-- ConfirmOrder
  BaseOrderCommand <|-- StartCooking
  BaseOrderCommand <|-- AssignCourier
  BaseOrderCommand <|-- CompleteDelivery
  OrderCommandDispatcher --> OrderCommand

  class OrderManagementService { <<interface>> }
  class OrderManagementProxy
  class RealOrderManagementService
  OrderManagementService <|.. OrderManagementProxy
  OrderManagementService <|.. RealOrderManagementService
  OrderManagementProxy --> RealOrderManagementService
```

Файлы: `orders/domain/order-component*.ts`, `order-state.ts`,
`order-command.ts`, `orders/application/order-management.proxy.ts`.

## 3. Платежи и интеграции (Factory Method + Adapter)

```mermaid
classDiagram
  class PaymentCreator {
    <<abstract>>
    #createPaymentHandler()* PaymentHandler
    +initialize(command) PaymentInitializationResult
  }
  class OnlinePaymentCreator
  class DeferredPaymentCreator
  class PaymentHandler { <<interface>> +prepare +execute }
  class OnlinePaymentHandler
  class DeferredPaymentHandler
  PaymentCreator <|-- OnlinePaymentCreator
  PaymentCreator <|-- DeferredPaymentCreator
  OnlinePaymentCreator ..> OnlinePaymentHandler
  DeferredPaymentCreator ..> DeferredPaymentHandler

  class PaymentGateway { <<interface>> +createPayment +verifyPayment +refundPayment }
  class DemoPaymentGatewayAdapter { +providerName }
  class DemoPaymentProvider
  PaymentGateway <|.. DemoPaymentGatewayAdapter
  DemoPaymentGatewayAdapter --> DemoPaymentProvider

  class NotificationProvider { <<interface>> +send }
  class TelegramNotificationAdapter
  class InAppNotificationProvider
  class TelegramModule
  NotificationProvider <|.. TelegramNotificationAdapter
  NotificationProvider <|.. InAppNotificationProvider
  TelegramNotificationAdapter --> TelegramModule
```

Файлы: `payments/factory/*`, `integrations/demo-payments/*`,
`integrations/telegram/*`, `notifications/in-app-notification.provider.ts`.

## 4. Fulfillment и матмодель

```mermaid
classDiagram
  class OrderFulfillmentProcess {
    <<abstract>>
    +advance(phase, ctx) FulfillmentStepResult
    #prepareForHandoff(ctx)
    #verifyPayment(ctx)
  }
  class PickupFulfillmentProcess
  class DeliveryFulfillmentProcess
  OrderFulfillmentProcess <|-- PickupFulfillmentProcess
  OrderFulfillmentProcess <|-- DeliveryFulfillmentProcess

  class FulfillmentFactory { <<abstract>> }
  class PickupOrderFactory
  class DeliveryOrderFactory
  FulfillmentFactory <|-- PickupOrderFactory
  FulfillmentFactory <|-- DeliveryOrderFactory
  FulfillmentFactory ..> OrderFulfillmentProcess

  class PricingStrategy { <<interface>> }
  class StandardPricingStrategy
  class PromotionalPricingStrategy
  PricingStrategy <|.. StandardPricingStrategy
  PricingStrategy <|.. PromotionalPricingStrategy

  class FulfillmentEstimationStrategy { <<interface>> }
  class PickupEstimationStrategy
  class DeliveryEstimationStrategy
  FulfillmentEstimationStrategy <|.. PickupEstimationStrategy
  FulfillmentEstimationStrategy <|.. DeliveryEstimationStrategy

  class MathematicalModelConfigurationRegistry {
    +static getInstance()$
    +registerVersion(d)
    +getCurrentVersion()
  }
  class OvenScheduler { +schedule(items, resources, activeTasks) ScheduleResult }
```

Файлы: `fulfillment/domain/*`, `mathematical-model/**`.

## 5. События (Observer)

```mermaid
classDiagram
  class DomainEventDispatcher {
    +dispatchAfterCommit(events) ObserverHandleResult[]
  }
  class DomainEventObserver { <<interface>> +supports(e) +handle(e) +critical }
  class OrderHistoryObserver
  class KitchenQueueObserver
  class NotificationObserver
  class AnalyticsObserver
  class InboxPort { <<interface>> }
  DomainEventDispatcher o-- DomainEventObserver
  DomainEventDispatcher --> InboxPort
  DomainEventObserver <|.. OrderHistoryObserver
  DomainEventObserver <|.. KitchenQueueObserver
  DomainEventObserver <|.. NotificationObserver
  DomainEventObserver <|.. AnalyticsObserver
```

Файлы: `business-processes/application/events/*`, `.../observers/*`.
