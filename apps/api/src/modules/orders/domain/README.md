# Объектное ядро заказов

Каталог `domain` содержит чистые TypeScript-классы без NestJS, Prisma и HTTP. Он реализует учебные паттерны **State**, **Command**, **Composite**, **Iterator** и использует иерархию продуктов и Decorator из `catalog/domain`.

## Основные API

- `order-types.ts` — 14 идентификаторов состояний, действия, роли, статусы оплаты, способы получения, BPMN event id и доменные ошибки.
- `order-state.ts` — абстрактный `OrderState`, отдельный concrete class для каждого состояния и `restoreOrderState(id)`.
- `order-context.ts` — восстанавливаемый `OrderContext`; делегирует действие текущему состоянию, проверяет роль и причину, увеличивает `version`.
- `order-component.ts` — `SingleProduct`, вложенный `ComboProduct`, фиксированная цена комбо, агрегаты ингредиентов и задач кухни.
- `order-component.iterator.ts` — concrete pre-order depth-first `OrderComponentIterator`, реализующий `IterableIterator<OrderComponent>`.
- `order-command.ts` — команды, порт `OrderCommandHandler` и invoker `OrderCommandDispatcher` со структурированным receipt.

Все денежные суммы выражены целыми копейками (`number`, safe integer). Цены дополнений передаются в decorators параметрами и могут быть получены из БД внешним слоем.

## Таблица переходов

| Исходное состояние     | Действие                  | Следующее состояние    | Дополнительное условие                                                                                   |
| ---------------------- | ------------------------- | ---------------------- | -------------------------------------------------------------------------------------------------------- |
| `CREATED`              | `REQUEST_PAYMENT`         | `PENDING_PAYMENT`      | Оплата становится `PENDING`                                                                              |
| `CREATED`              | `SUBMIT_FOR_CONFIRMATION` | `PENDING_CONFIRMATION` | —                                                                                                        |
| `CREATED`              | `CANCEL`                  | `CANCELLED`            | Обязательна причина                                                                                      |
| `PENDING_PAYMENT`      | `PAYMENT_SUCCEEDED`       | `PENDING_CONFIRMATION` | Роль `SYSTEM`; оплата становится `PAID`                                                                  |
| `PENDING_PAYMENT`      | `PAYMENT_FAILED`          | `PAYMENT_FAILED`       | Роль `SYSTEM`, причина; оплата становится `UNPAID`                                                       |
| `PENDING_PAYMENT`      | `CANCEL`                  | `CANCELLED`            | Обязательна причина                                                                                      |
| `PAYMENT_FAILED`       | `RETRY_PAYMENT`           | `PENDING_PAYMENT`      | Оплата становится `PENDING`                                                                              |
| `PAYMENT_FAILED`       | `CANCEL`                  | `CANCELLED`            | Обязательна причина                                                                                      |
| `PENDING_CONFIRMATION` | `CONFIRM`                 | `CONFIRMED`            | Роль `ADMIN`                                                                                             |
| `PENDING_CONFIRMATION` | `REJECT`                  | `REJECTED`             | Роль `ADMIN`, обязательна причина                                                                        |
| `PENDING_CONFIRMATION` | `CANCEL`                  | `CANCELLED`            | Обязательна причина                                                                                      |
| `CONFIRMED`            | `START_COOKING`           | `COOKING`              | Роль `KITCHEN` или `ADMIN`                                                                               |
| `CONFIRMED`            | `RAISE_ISSUE`             | `REQUIRES_RESOLUTION`  | Обязательна причина                                                                                      |
| `CONFIRMED`            | `CANCEL`                  | `CANCELLED`            | Обязательна причина                                                                                      |
| `COOKING`              | `COMPLETE_COOKING`        | `QUALITY_CHECK`        | Роль `KITCHEN` или `ADMIN`                                                                               |
| `COOKING`              | `RAISE_ISSUE`             | `REQUIRES_RESOLUTION`  | Обязательна причина                                                                                      |
| `COOKING`              | `CANCEL`                  | `CANCELLED`            | Обязательна причина                                                                                      |
| `QUALITY_CHECK`        | `QUALITY_FAILED`          | `COOKING`              | Обязательна причина; цикл доработки                                                                      |
| `QUALITY_CHECK`        | `QUALITY_PASSED`          | `PACKAGING`            | Роль `KITCHEN` или `ADMIN`                                                                               |
| `QUALITY_CHECK`        | `RAISE_ISSUE`             | `REQUIRES_RESOLUTION`  | Обязательна причина                                                                                      |
| `QUALITY_CHECK`        | `CANCEL`                  | `CANCELLED`            | Обязательна причина                                                                                      |
| `REQUIRES_RESOLUTION`  | `RESOLVE_ISSUE`           | `CONFIRMED`            | Роль `ADMIN`, обязательна причина                                                                        |
| `REQUIRES_RESOLUTION`  | `CANCEL`                  | `CANCELLED`            | Обязательна причина                                                                                      |
| `PACKAGING`            | `MARK_READY`              | `READY`                | Роль `KITCHEN` или `ADMIN`                                                                               |
| `PACKAGING`            | `RAISE_ISSUE`             | `REQUIRES_RESOLUTION`  | Обязательна причина                                                                                      |
| `PACKAGING`            | `CANCEL`                  | `CANCELLED`            | Обязательна причина                                                                                      |
| `READY`                | `ASSIGN_COURIER`          | `DELIVERING`           | Только `DELIVERY`; роль `COURIER` или `ADMIN`                                                            |
| `READY`                | `CONFIRM_PICKUP`          | `COMPLETED`            | Только `PICKUP` и оплата `PAID`                                                                          |
| `READY`                | `CANCEL`                  | `CANCELLED`            | Обязательна причина                                                                                      |
| `DELIVERING`           | `COMPLETE_DELIVERY`       | `COMPLETED`            | Только оплата `PAID`; роль `COURIER` или `ADMIN`                                                         |
| `DELIVERING`           | `CANCEL`                  | `CANCELLED`            | Обязательна причина                                                                                      |
| `COMPLETED`            | `INITIATE_REFUND`         | `COMPLETED`            | Операция без смены lifecycle-статуса; только `PAID`, роль `ADMIN`, причина; оплата становится `REFUNDED` |
| `REJECTED`             | —                         | терминальное           | Все действия запрещены                                                                                   |
| `CANCELLED`            | —                         | терминальное           | Все действия запрещены                                                                                   |

Для `COMPLETED` запрещены переходы в другие lifecycle-состояния. `INITIATE_REFUND` намеренно моделируется как same-state операцию, поскольку отдельного статуса возврата в заданной матрице нет.

Любое действие вне таблицы вызывает `OrderDomainError` с кодом `INVALID_TRANSITION`. Нарушение роли — `ACTION_FORBIDDEN`, условия оплаты/получения — `PRECONDITION_FAILED`, отсутствие причины — `INVALID_ACTION_METADATA`.

## Composite и Iterator

`ComboProduct.totalPriceMinor` возвращает только собственную фиксированную цену. Цены детей не прибавляются, поэтому вложенные комбо не приводят к двойному счёту. Для нескольких корней заказа используется `calculateOrderPriceMinor`.

Iterator включает посещаемый корень и обходит детей слева направо в pre-order DFS. `new OrderComponentIterator()` создаёт пустой обход. `aggregateIngredients()` и `getKitchenTasks()` используют iterator и обходят все листья вложенных комбо. `ComboProduct.add` запрещает прямые и косвенные циклы.

## Command и будущее persistence

Каждая команда выполняет делегирование `OrderContext.execute`. `OrderCommandDispatcher` проверяет конверт `expectedVersion`/`idempotencyKey`, вызывает переданный `OrderCommandHandler` и формирует receipt с actor, версиями, BPMN event id, причиной и metadata.

Реализация handler должна атомарно загрузить заказ, проверить optimistic version и идемпотентность, выполнить команду и сохранить результат. В домене нет in-memory или Prisma handler: это сознательно оставлено инфраструктурному слою.
