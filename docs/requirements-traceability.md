# Матрица трассировки требований — «Anime Pizza»

Статусы: `NOT_STARTED`, `IN_PROGRESS`, `IMPLEMENTED`, `VERIFIED`, `BLOCKED`.
`VERIFIED` выставляется только при наличии выполненного теста/прогона,
покрывающего требование; документация сама по себе статус не повышает.
Дата среза: 2026-12-09 (финальная волна). Доказательная база —
[testing-report.md](./testing-report.md): root unit 406/407 (API 358/359,
Web 45/45, shared 3/3; 1 падение в `fulfillment.test.ts`),
integration 72/72 (5/5 файлов), full E2E 32/32 (16 Chromium + 16 mobile),
compose lifecycle 1/1, BPMN retest 4/4, typecheck/builds/Docker images
зелёные, lint 0 errors / 54 warnings, UX-аудит основных страниц выполнен
(с оговорками, см. known-limitations). Coverage не измерялся.

**Счётчики по фактическим строкам матрицы** (42 строки): VERIFIED — 38,
IN_PROGRESS — 3 (TEST-001, PATTERN-004, PATTERN-012), IMPLEMENTED — 1
(DOC-002). «Все требования завершены» не заявляется.

## 1. Функциональные требования

| ID | Требование | Источник | Статус | Доказательство |
|---|---|---|---|---|
| FRONT-001 | Каталог меню по макетам | SRC-IMG | VERIFIED | E2E каталога/карточки + rendered UX: 60 позиций, формула цены, 320–1280px |
| FRONT-002 | Корзина и оформление заказа | SRC-IMG | VERIFIED | Полный E2E lifecycle и checkout validation; серверные ошибки и responsive проверены |
| FRONT-003 | Трекинг заказа через SSE | SRC-BPMN1 | VERIFIED | SSE unit + реальное браузерное подключение и E2E lifecycle |
| FRONT-004 | Кабинеты ролей (admin/kitchen/courier) | SRC-PROMPT | VERIFIED | E2E admin/kitchen + integration courier; read-only rendered audit всех ролей |
| FRONT-005 | Дашборды аналитики (ECharts) | SRC-PROMPT | VERIFIED | E2E `/math-model`: 8 charts, 375/768/1280px; admin dashboard rendered |
| FRONT-006 | Просмотр BPMN в UI (bpmn-js) | SRC-BPMN1/2 | VERIFIED | XML moddle 0 warnings; E2E 4/4, zoom/fit/radio/events, читаемый initial viewport |
| BACK-001 | Auth: JWT access + rotating refresh cookie | SRC-PROMPT | VERIFIED | Unit/integration-тесты auth и ротации refresh в зелёных прогонах |
| BACK-002 | RBAC + object ownership proxy | SRC-PROMPT | VERIFIED | `order-management.proxy.test.ts` + 7 security regression-тестов |
| BACK-003 | Checkout: quote + создание заказа | SRC-BPMN1 | VERIFIED | Интеграционные HTTP-прогоны quote → confirm (72/72) |
| BACK-004 | Демо-платежи (DEMO default) | SRC-PROMPT | VERIFIED | 72/72 integration; persistent PENDING, verify-сверка и reconcile после CANCELLED подтверждены независимым review |
| BACK-005 | Машина состояний заказа (14 состояний) | SRC-PROMPT/SRC-BPMN1 | VERIFIED | `order-state.test.ts` зелёный |
| BACK-006 | SSE + outbox after commit (lease/retry/backoff) | SRC-PROMPT | VERIFIED | `outbox-processor.test.ts`, `event-dispatcher.test.ts`, `realtime-stream.test.ts` |
| BACK-007 | Идемпотентность и optimistic version | SRC-PROMPT | VERIFIED | Интеграционные same-key/replay/crash-тесты платежей |
| DB-001 | Схема Prisma + миграции PostgreSQL | SRC-PROMPT | VERIFIED | Ранее выполнен локальный холодный `prisma migrate deploy`; integration использует реальный PostgreSQL. Удалённый CI-run не заявляется |
| DB-002 | Деньги в целых копейках | SRC-PROMPT | VERIFIED | Unit-тесты расчётов матмодели |
| DB-003 | Seed: демо-аккаунты и меню | SRC-PROMPT | VERIFIED | Холодный seed выполнялся; защита `ALLOW_DEMO_SEED=true` |
| DB-004 | Outbox/идемпотентность/версии — модели | SRC-PROMPT | VERIFIED | Используются integration-тестами (72/72) |
| BPMN1-001 | BPMN-диаграмма процесса заказа | SRC-BPMN1 | VERIFIED | XML + moddle-валидация 0 warnings; маппинг в `definitions.ts` |
| BPMN2-001 | BPMN-диаграмма приготовления и выполнения | SRC-BPMN2 | VERIFIED | То же |
| MATH-001 | Расчёт итога заказа (копейки, скидки, доставка) | SRC-PROMPT | VERIFIED | Unit-тесты pricing в общем прогоне |
| MATH-002 | Free delivery после скидок | SRC-PROMPT | VERIFIED | ADR-005, unit-тесты |
| SEC-001 | Хеширование паролей argon2 | SRC-PROMPT | VERIFIED | Auth-тесты (argon2 0.45.2) |
| SEC-002 | helmet/throttler/CORS | SRC-PROMPT | VERIFIED | Настроено в bootstrap; security review + integration |
| TEST-001 | Unit-тесты: расчёты, автомат статусов | SRC-PROMPT | IN_PROGRESS | 358/359; 1 падение в `fulfillment.test.ts` (PAYMENT_FAILED vs INVALID_ORDER_TRANSITION) |
| TEST-002 | Интеграционные тесты API | SRC-PROMPT | VERIFIED | 72/72 (5/5 файлов), лог `/tmp/anime-pizza-integration-final.log` |
| TEST-003 | E2E (Playwright): полный цикл заказа | SRC-PROMPT | VERIFIED | 32/32 без initial failures; lifecycle с UI collect-payment 3/3 на каждом проекте; BPMN retest 4/4 |
| DOC-001 | README с инструкциями запуска | SRC-PROMPT | VERIFIED | Команды сверены с package.json/compose; полный Compose startup и lifecycle E2E выполнены |
| DOC-002 | requirements/architecture/ADR/traceability | SRC-PROMPT | IMPLEMENTED | Текущий комплект документов |

## 2. Паттерны GoF (14)

Полное описание, диаграммы и tradeoffs — [design-patterns.md](./design-patterns.md).
Пути относительно `apps/api/src/modules/`.

| ID | Паттерн | Файлы | Ключевые классы | Тест | Демо | Статус |
|---|---|---|---|---|---|---|
| PATTERN-001 | Strategy | `mathematical-model/pricing/*`, `mathematical-model/estimation/fulfillment-estimation.ts` | `PricingStrategy`, `Standard/PromotionalPricingStrategy`, `FulfillmentEstimationStrategy`, `Pickup/DeliveryEstimationStrategy` | `pricing-strategy.test.ts` | `POST /api/model/calculate-price`, `/math-model` | VERIFIED |
| PATTERN-002 | Observer | `business-processes/application/events/event-dispatcher.ts`, `.../observers/*.ts` | `DomainEventDispatcher`, `OrderHistory/KitchenQueue/Notification/AnalyticsObserver` | `event-dispatcher.test.ts` | Смена статуса → история, кухня, уведомления | VERIFIED |
| PATTERN-003 | Factory Method | `payments/factory/payment-creator.ts`, `online-payment.creator.ts`, `deferred-payment.creator.ts`; **production call**: `payments/payment-operations.service.ts` | `PaymentCreator`, `OnlinePaymentCreator`, `DeferredPaymentCreator`, `PaymentHandler` | `payment-creator.test.ts` + integration через реальный `PaymentOperationsService` | `POST /orders/:id/payments` → `OnlinePaymentCreator.initialize` | VERIFIED |
| PATTERN-004 | Abstract Factory | `fulfillment/domain/fulfillment.factory.ts` | `FulfillmentFactory`, `PickupOrderFactory`, `DeliveryOrderFactory` | `fulfillment.test.ts` — **падает** (1 из 359) | Завершение pickup/delivery разными процессами | IN_PROGRESS |
| PATTERN-005 | Decorator | `catalog/domain/pizza-component.ts` | `PizzaComponent`, `BasePizza`, `PizzaDecorator`, `Topping/ExtraCheese/Mushroom/Pepperoni/SauceDecorator` | `pizza-decorator.test.ts` | `/product/[id]` — добавки меняют цену | VERIFIED |
| PATTERN-006 | Command | `orders/domain/order-command.ts` | `OrderCommand`, `BaseOrderCommand`, `Confirm/StartCooking/AssignCourier/…`, `OrderCommandDispatcher` | `order-command.test.ts` | Кнопки `/kitchen`, `/courier` | VERIFIED |
| PATTERN-007 | Singleton | `mathematical-model/config/mathematical-model-configuration.registry.ts` | `MathematicalModelConfigurationRegistry` (per process) | `…registry.test.ts` | `GET /api/model/parameters` | VERIFIED |
| PATTERN-008 | Facade | `checkout/order-checkout.facade.ts` | `OrderCheckoutFacade` | HTTP-прогоны quote/confirm (integration 72/72) | `/checkout` | VERIFIED |
| PATTERN-009 | Adapter | `integrations/demo-payments/*`, `integrations/telegram/*` | `DemoPaymentGatewayAdapter`, `TelegramNotificationAdapter` | adapter-тесты + contract-тест | Демо-оплата, Telegram DEMO | VERIFIED |
| PATTERN-010 | Iterator | `orders/domain/order-component.iterator.ts` | `OrderComponentIterator`, `createIterator()` | `order-component.iterator.test.ts` | Кухонные задачи из составного заказа | VERIFIED |
| PATTERN-011 | Composite | `orders/domain/order-component.ts` | `OrderComponent`, `SingleProduct`, `ComboProduct` | `order-component.test.ts` | Комбо-наборы | VERIFIED |
| PATTERN-012 | Template Method | `fulfillment/domain/order-fulfillment.process.ts` | `OrderFulfillmentProcess`, `Pickup/DeliveryFulfillmentProcess` | `fulfillment.test.ts` — **падает** (тот же дефект) | Подтверждение самовывоза vs доставки | IN_PROGRESS |
| PATTERN-013 | State | `orders/domain/order-state.ts` | `OrderState`, 14 состояний, `STATE_FACTORIES` | `order-state.test.ts` | Отмена/повторная оплата по состояниям | VERIFIED |
| PATTERN-014 | Proxy | `orders/application/order-management.proxy.ts` | `OrderManagementProxy`, `RealOrderManagementService` | `order-management.proxy.test.ts` | RBAC + ownership на каждую операцию | VERIFIED |

## 3. BPMN-трассировка (BPMN 1 — «Оформление и обработка заказа»)

Полный построчный маппинг элементов (подписи, дорожки, conditionExpression) —
[bpmn-execution-mapping.md](./bpmn-execution-mapping.md); машиночитаемая
версия — `apps/api/src/modules/business-processes/definitions.ts`
(`ORDER_PROCESSING_ELEMENT_MAPPINGS`). Ниже каждая material-активность и
каждый шлюз представлены строкой или однозначной группой ID.
Статус VERIFIED — при выполненном backend-тесте; UI/E2E-подтверждение
отдельно помечено IN_PROGRESS.

| BPMN ID (группа) | Backend | Frontend | Тест | Сценарий | Статус |
|---|---|---|---|---|---|
| `StartEvent_PokupkaPizza`, `Task_ZagruzkaKataloga` | GET каталога пицц | `/catalog` | integration (каталог) | Открытие витрины | VERIFIED (backend) / VERIFIED (E2E UI) |
| `Task_VybratPizzu`, `Task_RaschetStoimostiPozicii`, `Task_DobavitPoziciu` | Позиция заказа: Decorator-цена, добавление в корзину | `/product/[id]`, `/cart` | `pizza-decorator.test.ts`, integration cart | Сборка позиции с добавками | VERIFIED (backend) / VERIFIED (E2E UI) |
| `Task_RaschetStoimostiKorziny`, `Gateway_DobavitEshe` | Пересчёт корзины; `addMoreItems` | `/cart` | integration cart/quote | Цикл «добавить ещё» | VERIFIED (backend) |
| `Task_OformitZakaz`, `Task_VvestiKontakty`, `Task_ProverkaDannyh`, `Gateway_DannyeKorrektny` | Валидация контактов (Zod, `contactDataValid`) | `/checkout` форма | integration checkout (валидация DTO) | Ввод и проверка контактов | VERIFIED (backend) / VERIFIED (E2E UI) |
| `Task_VybratSposobPolucheniya`, `Gateway_SposobPolucheniya` | `receivingMethod`: DELIVERY/PICKUP | `/checkout` | integration pickup и delivery прогоны | Выбор способа получения | VERIFIED |
| `Task_UkazatAdres`, `Task_ProverkaZony`, `Gateway_AdresVZone` | Проверка адреса по зоне (`addressInDeliveryZone`) | `/checkout` | integration checkout (зона доставки) | Адрес в/вне зоны | VERIFIED |
| `Task_NulevayaDostavka`, `Task_RaschetDostavki`, `Task_RaschetItogovoy` | Расчёт доставки и итогового quote (TTL 10 мин) | `/checkout` | unit pricing + integration quote | Итоговая стоимость | VERIFIED |
| `Task_RaschetVremeni`, `Task_OtobrazhenieRezultata` | Прогноз матмоделью (estimation Strategy) | `/checkout` | unit estimation + integration quote | Прогноз времени | VERIFIED |
| `Task_PodtverditZakaz`, `Task_SozdanieZakaza` | POST /orders → `CREATED` | `/checkout` | integration confirm (72/72) | Создание заказа | VERIFIED |
| `Gateway_ProdolzhitOformlenie`, `EndEvent_ZakazOtmenyen` | `continueCheckout`; отмена → `CANCELLED` | `/checkout` | order-state тесты отмены | Отказ на оформлении | VERIFIED |
| `Task_VybratSposobOplaty`, `Gateway_SposobOplaty` | `paymentMethod`: ONLINE/ON_RECEIPT → `AWAITING_PAYMENT` | `/checkout` | integration обоих методов | Выбор оплаты | VERIFIED |
| `Task_OplataOnline`, `Task_ObrabotkaPlatezha`, `Gateway_OplataProshla` | DemoPay через `OnlinePaymentCreator` (Factory Method); `paymentSucceeded` | `/orders/[id]` оплата | integration платежей + `payment-creator.test.ts` | Онлайн-оплата успех/отказ | VERIFIED |
| `Task_PovtoritPopytku` | Retry из `PAYMENT_FAILED`; успешный повтор переводит заказ к подтверждению | `/orders/[id]` | integration failure → retry → success | Повторная оплата | VERIFIED (backend) |
| `Task_FiksaciaOtlozhennoy` | Отложенная оплата (DEFERRED) → `AWAITING_PAYMENT` | `/checkout` | integration deferred payment | Оплата при получении | VERIFIED |
| `Task_ProveritVozmozhnost`, `Gateway_MozhnoVypolnit`, `Task_OtklonitZakaz` | Проверка выполнимости; `canFulfillOrder`; отклонение → `CANCELLED` | `/admin` | order-command тесты `RejectOrder` | Проверка администратором | VERIFIED (backend) / VERIFIED (E2E UI) |
| `Gateway_ZakazOplachen`, `Task_VozvratSredstv`, `EndEvent_ZakazOtklonen_Refund`, `EndEvent_ZakazOtklonen` | `orderPaid`; refund через демо-шлюз → `REFUNDED`/`CANCELLED` | `/admin` | integration refund (гонки, crash recovery) | Возврат при отклонении | VERIFIED |
| `Task_PodtverditZakazAdmin`, `Task_SostoyanieConfirmed`, `Task_OpovesheniePokupatelya`, `Task_PeredachaNaKuhnyu`, `EndEvent_ZakazPeredan` | Подтверждение → `CONFIRMED`, уведомление, постановка в кухонную очередь | `/admin`, `/kitchen` | integration confirm + Observer-тесты | Передача на кухню (мост в БПМН 2) | VERIFIED (backend) |

## 4. BPMN-трассировка (BPMN 2 — «Приготовление и выполнение заказа»)

Машиночитаемая версия — `ORDER_FULFILLMENT_ELEMENT_MAPPINGS` в
`definitions.ts`. Полные подписи и условия шлюзов —
[bpmn-execution-mapping.md](./bpmn-execution-mapping.md).

| BPMN ID (группа) | Backend | Frontend | Тест | Сценарий | Статус |
|---|---|---|---|---|---|
| `StartEvent_ZakazPoluchen`, `Task_IzuchitInformaciu`, `Task_PrinyatVRabotu` | Приём заказа кухней из очереди (`CONFIRMED`) | `/kitchen` | integration kitchen flow | Просмотр и приём заказа | VERIFIED (backend) / VERIFIED (E2E UI) |
| `Gateway_VozmozhnoPrigotovit` | `cookingPossible`; Нет — эскалация админу | `/kitchen` | order-command тесты | Оценка возможности готовки | VERIFIED (backend) |
| `Task_SostoyanieCooking`, `Task_PrigotovitPiccu`, `Task_ProveritKachestvo` | Переход `PREPARING` (COOKING), приготовление, QC | `/kitchen` | `order-state.test.ts`, integration | Приготовление и контроль качества | VERIFIED |
| `Gateway_Sootvetstvuet` | `qualityOk`; Нет — цикл приготовления | `/kitchen` | order-command `RecordQualityCheck` | Контроль качества | VERIFIED |
| `Task_UpakovatZakaz`, `Task_SostoyanieReady` | Упаковка → `READY_FOR_DISPATCH` (READY) | `/kitchen` | integration fulfillment | Готовность к выдаче | VERIFIED |
| `Task_IzuchitInformaciu`→эскалация: `Task_IzuchitProblemu`, `IntermediateThrow_SoobshitOProbleme`, `IntermediateCatch_PoluchitReshenie`, `Gateway_ProblemaReshena`, `Task_PeredatNaKuhnyu` | `REQUIRES_RESOLUTION`, message flow с клиентом, `problemResolved`, повтор на кухне | `/admin` | integration resolution flow | Разрешение проблемы приготовления | VERIFIED (backend) |
| `Task_OtmenitZakaz_Admin`, `Gateway_ZakazOplachen_Admin`, `Task_VozvratSredstv_Admin`, `EndEvent_ZakazOtmenen_Admin_Refund`, `EndEvent_ZakazOtmenen_Admin` | Отмена админом, `orderPaid`, refund → `REFUNDED`/`CANCELLED` | `/admin` | integration refund/отмена | Отмена с возвратом | VERIFIED |
| `Task_UvedomitOGotovnosti` | Уведомление о готовности (Observer) | — | `event-dispatcher.test.ts` | IN_APP/TELEGRAM(DEMO) | VERIFIED |
| `Gateway_SposobPolucheniyaFul` | `receivingMethod`: DELIVERY/PICKUP | `/admin` | integration обе ветки | Маршрутизация выдачи | VERIFIED |
| `Task_NaznachitKuriera` | Назначение курьера → `COURIER_ASSIGNED` | `/admin` | order-command `AssignCourier` + integration | UC-A3 назначение курьера | VERIFIED |
| `Task_SostoyanieDelivering`, `Gateway_DostavkaVozmozhna` | `DELIVERING`; `deliveryPossible` | `/courier` | integration delivery flow | Выезд курьера | VERIFIED |
| `Task_OtmenitZakaz_Dostavka`, `Gateway_ZakazOplachen_Dostavka`, `Task_VozvratSredstv_Dostavka`, `EndEvent_ZakazOtmenen_Dostavka_Refund`, `EndEvent_ZakazOtmenen_Dostavka` | Отмена при невозможности доставки, refund | `/admin` | integration отмена доставки | Невозможная доставка | VERIFIED |
| `Task_ProveritNomerZakaza`, `Gateway_OplataPriPoluchenii_Samovyvoz`, `Task_PrinyatOplatu_Samovyvoz`, `Gateway_Uspeshno_Samovyvoz`, `Task_PeredatZakaz_Samovyvoz`, `Task_PodtverditVydachu`, `EndEvent_ProcesOkonchen` | Выдача pickup: проверка номера, приём оплаты (`collectDeferred`), выдача → `PAID`/`COMPLETED` | `/admin` | integration pickup-сценарий (72/72) | Самовывоз end-to-end | VERIFIED |
| `Task_OtmenitZakaz_Samovyvoz`, `Gateway_ZakazOplachen_Samovyvoz`, `Task_VozvratSredstv_Samovyvoz`, `EndEvent_ZakazOtmenen_Samovyvoz_Refund`, `EndEvent_ZakazOtmenen_Samovyvoz` | Отмена при неуспешной оплате при выдаче*, refund | `/admin` | integration failed collect | Неуспешная оплата на самовывозе | VERIFIED |
| `Task_DostavitZakaz`, `Gateway_OplataPriPoluchenii_Dostavka`, `Task_PrinyatOplatu_Dostavka`, `Gateway_Uspeshno_Dostavka`, `Task_PeredatZakaz_Dostavka`, `Task_PodtverditDostavku` | Доставка курьером (`PICKED_UP` → `DELIVERED`), приём оплаты курьером | `/courier` | integration delivery-сценарий; courier path security-тесты | Доставка end-to-end | VERIFIED |
| `Task_ZafiksirovatRezultat`, `Task_SostoyanieCompleted`, `Task_SohranitVremya`, `Task_ObnovitDannye`, `Task_UvedomitOZavershenii`, `EndEvent_ZakazVypolnen` | Фиксация оплаты → `PAID`, переход `COMPLETED`, фактическое время для калибровки, финальное обновление, уведомление | `/courier` | integration completion + accuracy-данные матмодели | Завершение заказа | VERIFIED |
| `Task_OtmenitZakaz_Kurier`, `Gateway_ZakazOplachen_Kurier`, `Task_VozvratSredstv_Kurier`, `EndEvent_ZakazOtmenen_Kurier_Refund`, `EndEvent_ZakazOtmenen_Kurier` | Отмена курьером при неуспешной оплате*, refund | `/courier` | integration failed collect (delivery) | Неуспешная оплата при доставке | VERIFIED |

\* Совместимая интерпретация веток возврата после неуспешной оплаты при
получении — см. «Неоднозначности источников» в
[bpmn-analysis.md](./bpmn-analysis.md).

## 5. Открытые расхождения

1. `fulfillment.test.ts` (Abstract Factory + Template Method): ожидается
   `PAYMENT_FAILED`, получено `INVALID_ORDER_TRANSITION` — статусы
   PATTERN-004/PATTERN-012 понижены до IN_PROGRESS. Этот тест не относится
   к повторной онлайн-оплате: integration retry проходит успешно.
2. E2E завершён: 32/32 без initial failures, BPMN 4/4, compose lifecycle
   1/1 (`/tmp/anime-pizza-compose-e2e.log`), UX-аудит основных страниц
   выполнен с оговорками (live 429 и ручной pan не воспроизводились;
   независимый retest badge видел пустую корзину; slow-network,
   SVG fullscreen/download и опасные demo-действия не проверялись —
   см. known-limitations п. 14).
3. Финансовые PENDING/verify/cancel→settle дефекты исправлены и закрыты
   повторным независимым review; integration — 72/72.
4. Coverage не измерялся; LIVE Telegram, production deploy, нагрузочные
   и внешний пентест — вне доказательной базы
   (см. [known-limitations.md](./known-limitations.md)).
