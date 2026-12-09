# Маппинг BPMN-элементов на backend-операции и состояния заказа

Машиночитаемая версия этого маппинга —
`apps/api/src/modules/business-processes/definitions.ts`
(`ORDER_PROCESSING_ELEMENT_MAPPINGS`, `ORDER_FULFILLMENT_ELEMENT_MAPPINGS`).
Состояния заказа — по ADR-003 (14 состояний, см.
[architecture-decisions.md](./architecture-decisions.md)).

## БПМН 1 — «Оформление и обработка заказа» (`Process_OrderProcessing`)

| BPMN element ID | Подпись | Дорожка | Backend-операция | Состояние после |
|---|---|---|---|---|
| `StartEvent_PokupkaPizza` | Покупка пиццы | Покупатель | Покупатель открывает витрину | — |
| `Task_ZagruzkaKataloga` | Загрузка каталога | Покупатель | GET каталога пицц | — |
| `Task_VybratPizzu` | Выбрать пиццу со всеми уточнениями | Покупатель | Выбор пиццы, размера, теста, добавок | — |
| `Task_RaschetStoimostiPozicii` | Расчёт стоимости позиции | Покупатель | Расчёт цены позиции (копейки, BR-1) | — |
| `Task_DobavitPoziciu` | Добавить позицию в корзину | Покупатель | Добавление позиции в корзину | — |
| `Task_RaschetStoimostiKorziny` | Расчёт стоимости корзины | Покупатель | Пересчёт корзины с промокодом | — |
| `Gateway_DobavitEshe` | Добавить ещё позицию? | Покупатель | `addMoreItems`; Да — цикл к выбору пиццы | — |
| `Task_OformitZakaz` | Оформить заказ | Покупатель | Переход к оформлению (checkout) | — |
| `Task_VvestiKontakty` | Ввести контактные данные | Покупатель | Ввод имени и телефона | — |
| `Task_ProverkaDannyh` | Проверка корректности данных | Покупатель | Валидация контактов (Zod) | — |
| `Gateway_DannyeKorrektny` | Данные корректны? | Покупатель | `contactDataValid`; Нет — цикл ввода | — |
| `Task_VybratSposobPolucheniya` | Выбрать способ получения | Покупатель | Выбор: доставка/самовывоз | — |
| `Gateway_SposobPolucheniya` | Как получить заказ? | Покупатель | `receivingMethod`: DELIVERY/PICKUP | — |
| `Task_UkazatAdres` | Указать адрес доставки | Покупатель | Ввод адреса доставки | — |
| `Task_ProverkaZony` | Проверка зоны доставки | Покупатель | Проверка адреса по зоне доставки | — |
| `Gateway_AdresVZone` | Адрес в зоне доставки? | Покупатель | `addressInDeliveryZone`; Нет — цикл адреса | — |
| `Task_NulevayaDostavka` | Установка нулевой стоимости доставки | Покупатель | Доставка = 0 для самовывоза | — |
| `Task_RaschetDostavki` | Расчёт стоимости доставки | Покупатель | Расчёт стоимости доставки | — |
| `Task_RaschetItogovoy` | Расчёт итоговой стоимости | Покупатель | Итоговый quote (TTL 10 мин, BR-3) | — |
| `Task_RaschetVremeni` | Расчёт прогнозируемого времени выполнения | Покупатель | Прогноз матмоделью (mathematical-model) | — |
| `Task_OtobrazhenieRezultata` | Отображение результата модели | Покупатель | Показ итога и времени покупателю | — |
| `Task_PodtverditZakaz` | Подтвердить заказ | Покупатель | POST /orders — подтверждение | — |
| `Task_SozdanieZakaza` | Создание заказа в базе данных | Покупатель | Создание заказа, номер | `CREATED` |
| `Gateway_ProdolzhitOformlenie` | Продолжить оформление? | Покупатель | `continueCheckout`; Нет — отмена | — |
| `EndEvent_ZakazOtmenyen` | Заказ отменён | Покупатель | Отмена на этапе оформления | `CANCELLED` |
| `Task_VybratSposobOplaty` | Выбрать способ оплаты | Покупатель | Выбор: онлайн/при получении | `AWAITING_PAYMENT` |
| `Gateway_SposobOplaty` | Как оплатить заказ? | Покупатель | `paymentMethod`: ONLINE/ON_RECEIPT | — |
| `Task_OplataOnline` | Оплата через платёжный сервис | Покупатель | Оплата через демо-шлюз | — |
| `Task_ObrabotkaPlatezha` | Обработка платежа | Покупатель | Обработка результата платежа | — |
| `Gateway_OplataProshla` | Оплата прошла? | Покупатель | `paymentSucceeded`; Нет — повтор | — |
| `Task_PovtoritPopytku` | Повторить попытку оплаты | Покупатель | Повтор оплаты, цикл к выбору способа | `PAYMENT_FAILED` |
| `Task_FiksaciaOtlozhennoy` | Фиксация отложенной оплаты | Покупатель | Оплата при получении зафиксирована | `AWAITING_PAYMENT` |
| `Task_ProveritVozmozhnost` | Проверить возможность выполнения заказа | Администратор | Проверка ингредиентов/загрузки | — |
| `Gateway_MozhnoVypolnit` | Можно выполнить заказ? | Администратор | `canFulfillOrder` | — |
| `Task_OtklonitZakaz` | Отклонить заказ | Администратор | Отклонение заказа | `CANCELLED` |
| `Gateway_ZakazOplachen` | Заказ оплачен? | Администратор | `orderPaid`; Да — возврат | — |
| `Task_VozvratSredstv` | Возврат средств | Администратор | Refund через демо-шлюз | `REFUNDED` |
| `EndEvent_ZakazOtklonen_Refund` | Заказ отклонён | Администратор | Отклонён после возврата | `REFUNDED` |
| `EndEvent_ZakazOtklonen` | Заказ отклонён | Администратор | Отклонён без возврата | `CANCELLED` |
| `Task_PodtverditZakazAdmin` | Подтвердить заказ | Администратор | Подтверждение администратором | — |
| `Task_SostoyanieConfirmed` | Изменение состояния на CONFIRMED | Администратор | Переход состояния | `CONFIRMED` |
| `Task_OpovesheniePokupatelya` | Оповещение покупателя | Администратор | Уведомление о подтверждении | — |
| `Task_PeredachaNaKuhnyu` | Передача заказа на кухню | Администратор | Постановка в очередь кухни → БПМН 2 | — |
| `EndEvent_ZakazPeredan` | Заказ передан на приготовление | Администратор | Конец процесса оформления | `CONFIRMED` |

Условия исходящих потоков шлюзов (conditionExpression):

- `Gateway_DobavitEshe`: Да `${addMoreItems == true}` / Нет `${addMoreItems == false}`
- `Gateway_DannyeKorrektny`: Да `${contactDataValid == true}` / Нет `${contactDataValid == false}`
- `Gateway_SposobPolucheniya`: Доставка `${receivingMethod == 'DELIVERY'}` / Самовывоз `${receivingMethod == 'PICKUP'}`
- `Gateway_AdresVZone`: Да `${addressInDeliveryZone == true}` / Нет `${addressInDeliveryZone == false}`
- `Gateway_ProdolzhitOformlenie`: Да `${continueCheckout == true}` / Нет `${continueCheckout == false}`
- `Gateway_SposobOplaty`: Онлайн `${paymentMethod == 'ONLINE'}` / При получении `${paymentMethod == 'ON_RECEIPT'}`
- `Gateway_OplataProshla`: Да `${paymentSucceeded == true}` / Нет `${paymentSucceeded == false}`
- `Gateway_MozhnoVypolnit`: Да `${canFulfillOrder == true}` / Нет `${canFulfillOrder == false}`
- `Gateway_ZakazOplachen`: Да `${orderPaid == true}` / Нет `${orderPaid == false}`

## БПМН 2 — «Приготовление и выполнение заказа» (`Process_OrderFulfillment`)

| BPMN element ID | Подпись | Дорожка | Backend-операция | Состояние после |
|---|---|---|---|---|
| `StartEvent_ZakazPoluchen` | Заказ получен | Кухня | Сообщение из БПМН 1 «Передача заказа на кухню» | `CONFIRMED` |
| `Task_IzuchitInformaciu` | Изучить информацию о заказе | Кухня | Просмотр состава заказа | — |
| `Task_PrinyatVRabotu` | Принять заказ в работу | Кухня | Приём заказа кухней | — |
| `Gateway_VozmozhnoPrigotovit` | Возможно приготовить заказ? | Кухня | `cookingPossible`; Нет — эскалация | — |
| `Task_SostoyanieCooking` | Изменить состояние на COOKING | Кухня | Переход состояния (COOKING → PREPARING) | `PREPARING` |
| `Task_PrigotovitPiccu` | Приготовить пиццу | Кухня | Приготовление позиций | — |
| `Task_ProveritKachestvo` | Проверить качество заказа | Кухня | Контроль качества | — |
| `Gateway_Sootvetstvuet` | Заказ соответствует требованиям? | Кухня | `qualityOk`; Нет — цикл приготовления | — |
| `Task_UpakovatZakaz` | Упаковать заказ | Кухня | Упаковка | — |
| `Task_SostoyanieReady` | Изменить состояние на READY | Кухня | Переход состояния (READY → READY_FOR_DISPATCH) | `READY_FOR_DISPATCH` |
| `Task_IzuchitProblemu` | Изучить проблему | Администратор | Анализ проблемы приготовления | — |
| `IntermediateThrow_SoobshitOProbleme` | Сообщить покупателю о проблеме | Администратор | Message flow к пулу «Клиент» | — |
| `IntermediateCatch_PoluchitReshenie` | Получить решение покупателя | Администратор | Message flow от пула «Клиент» | — |
| `Gateway_ProblemaReshena` | Проблема решена? | Администратор | `problemResolved`; Да — повтор на кухне | — |
| `Task_PeredatNaKuhnyu` | Передать заказ на кухню | Администратор | Возврат на кухню (повторная попытка) | — |
| `Task_OtmenitZakaz_Admin` | Отменить заказ | Администратор | Отмена при неразрешимой проблеме | `CANCELLED` |
| `Gateway_ZakazOplachen_Admin` | Заказ оплачен? | Администратор | `orderPaid` | — |
| `Task_VozvratSredstv_Admin` | Инициировать возврат средств | Администратор | Refund через демо-шлюз | `REFUNDED` |
| `EndEvent_ZakazOtmenen_Admin_Refund` | Заказ отменён | Администратор | Отмена после возврата | `REFUNDED` |
| `EndEvent_ZakazOtmenen_Admin` | Заказ отменён | Администратор | Отмена без возврата | `CANCELLED` |
| `Task_UvedomitOGotovnosti` | Уведомить покупателя о готовности | Администратор | Уведомление о готовности | — |
| `Gateway_SposobPolucheniyaFul` | Какой способ получения выбран? | Администратор | `receivingMethod`: DELIVERY/PICKUP | — |
| `Task_NaznachitKuriera` | Назначить курьера | Администратор | Назначение курьера (UC-A3) | `COURIER_ASSIGNED` |
| `Task_SostoyanieDelivering` | Изменить состояние на DELIVERING | Администратор | Переход состояния | `DELIVERING` |
| `Gateway_DostavkaVozmozhna` | Доставка возможна? | Администратор | `deliveryPossible`; Нет — отмена | — |
| `Task_OtmenitZakaz_Dostavka` | Отменить заказ | Администратор | Отмена при невозможности доставки | `CANCELLED` |
| `Gateway_ZakazOplachen_Dostavka` | Заказ оплачен? | Администратор | `orderPaid` | — |
| `Task_VozvratSredstv_Dostavka` | Инициировать возврат средств | Администратор | Refund через демо-шлюз | `REFUNDED` |
| `EndEvent_ZakazOtmenen_Dostavka_Refund` | Заказ отменён | Администратор | Отмена после возврата | `REFUNDED` |
| `EndEvent_ZakazOtmenen_Dostavka` | Заказ отменён | Администратор | Отмена без возврата | `CANCELLED` |
| `Task_ProveritNomerZakaza` | Проверить номер заказа | Администратор | Проверка номера при самовывозе | — |
| `Gateway_OplataPriPoluchenii_Samovyvoz` | Оплата при получении? | Администратор | `paymentOnReceipt` | — |
| `Task_PrinyatOplatu_Samovyvoz` | Принять оплату | Администратор | Приём оплаты при выдаче | — |
| `Gateway_Uspeshno_Samovyvoz` | Успешно? | Администратор | `paymentSucceeded`; Нет — отмена* | — |
| `Task_PeredatZakaz_Samovyvoz` | Передать заказ покупателю | Администратор | Выдача заказа | `PAID` |
| `Task_PodtverditVydachu` | Подтвердить выдачу заказа | Администратор | Подтверждение выдачи | `COMPLETED` |
| `EndEvent_ProcesOkonchen` | Процесс окончен | Администратор | Конец ветки самовывоза | `COMPLETED` |
| `Task_OtmenitZakaz_Samovyvoz` | Отменить заказ | Администратор | Отмена при неуспешной оплате* | `CANCELLED` |
| `Gateway_ZakazOplachen_Samovyvoz` | Заказ оплачен? | Администратор | `orderPaid` (обычно Нет)* | — |
| `Task_VozvratSredstv_Samovyvoz` | Инициировать возврат средств | Администратор | Refund при ранее оплаченном заказе* | `REFUNDED` |
| `EndEvent_ZakazOtmenen_Samovyvoz_Refund` | Заказ отменён | Администратор | Отмена после возврата* | `REFUNDED` |
| `EndEvent_ZakazOtmenen_Samovyvoz` | Заказ отменён | Администратор | Отмена без возврата* | `CANCELLED` |
| `Task_DostavitZakaz` | Доставить заказ | Курьер | Доставка по адресу (выезд = `PICKED_UP`) | `PICKED_UP` |
| `Gateway_OplataPriPoluchenii_Dostavka` | Оплата при получении? | Курьер | `paymentOnReceipt` | — |
| `Task_PrinyatOplatu_Dostavka` | Принять оплату | Курьер | Приём оплаты курьером | — |
| `Gateway_Uspeshno_Dostavka` | Успешно? | Курьер | `paymentSucceeded`; Нет — отмена* | — |
| `Task_PeredatZakaz_Dostavka` | Передать заказ покупателю | Курьер | Вручение заказа | `DELIVERED` |
| `Task_PodtverditDostavku` | Подтвердить выполнение доставки | Курьер | Подтверждение доставки | `DELIVERED` |
| `Task_ZafiksirovatRezultat` | Зафиксировать результат оплаты | Курьер | Фиксация статуса оплаты | `PAID` |
| `Task_SostoyanieCompleted` | Изменить состояние на COMPLETED | Курьер | Переход в финальное состояние | `COMPLETED` |
| `Task_SohranitVremya` | Сохранить фактическое время выполнения | Курьер | Фактическое время для калибровки модели | — |
| `Task_ObnovitDannye` | Обновить данные заказа в базе данных | Курьер | Финальное обновление заказа | — |
| `Task_UvedomitOZavershenii` | Уведомить покупателя о завершении | Курьер | Уведомление о завершении | — |
| `EndEvent_ZakazVypolnen` | Заказ выполнен | Курьер | Конец ветки доставки | `COMPLETED` |
| `Task_OtmenitZakaz_Kurier` | Отменить заказ | Курьер | Отмена при неуспешной оплате* | `CANCELLED` |
| `Gateway_ZakazOplachen_Kurier` | Заказ оплачен? | Курьер | `orderPaid` (обычно Нет)* | — |
| `Task_VozvratSredstv_Kurier` | Инициировать возврат средств | Курьер | Refund при ранее оплаченном заказе* | `REFUNDED` |
| `EndEvent_ZakazOtmenen_Kurier_Refund` | Заказ отменён | Курьер | Отмена после возврата* | `REFUNDED` |
| `EndEvent_ZakazOtmenen_Kurier` | Заказ отменён | Курьер | Отмена без возврата* | `CANCELLED` |

\* Совместимая интерпретация веток возврата после неуспешной оплаты при
получении — см. раздел «Неоднозначности источников» в
[bpmn-analysis.md](./bpmn-analysis.md).

Условия исходящих потоков шлюзов (conditionExpression):

- `Gateway_VozmozhnoPrigotovit`: Да `${cookingPossible == true}` / Нет `${cookingPossible == false}`
- `Gateway_Sootvetstvuet`: Да `${qualityOk == true}` / Нет `${qualityOk == false}`
- `Gateway_ProblemaReshena`: Да `${problemResolved == true}` / Нет `${problemResolved == false}`
- `Gateway_SposobPolucheniyaFul`: Доставка `${receivingMethod == 'DELIVERY'}` / Самовывоз `${receivingMethod == 'PICKUP'}`
- `Gateway_DostavkaVozmozhna`: Да `${deliveryPossible == true}` / Нет `${deliveryPossible == false}`
- `Gateway_OplataPriPoluchenii_Samovyvoz` / `Gateway_OplataPriPoluchenii_Dostavka`: Да `${paymentOnReceipt == true}` / Нет `${paymentOnReceipt == false}`
- `Gateway_Uspeshno_Samovyvoz` / `Gateway_Uspeshno_Dostavka`: Да `${paymentSucceeded == true}` / Нет `${paymentSucceeded == false}`
- `Gateway_ZakazOplachen_Admin` / `Gateway_ZakazOplachen_Dostavka` / `Gateway_ZakazOplachen_Samovyvoz` / `Gateway_ZakazOplachen_Kurier`: Да `${orderPaid == true}` / Нет `${orderPaid == false}`

## Соответствие подписей состояний доменной модели (ADR-003)

| Подпись на диаграмме | Состояние доменной модели |
|---|---|
| CONFIRMED | `CONFIRMED` |
| COOKING | `PREPARING` |
| READY | `READY_FOR_DISPATCH` |
| DELIVERING | `DELIVERING` (выезд курьера фиксируется как `PICKED_UP`) |
| COMPLETED | `COMPLETED` |
| Заказ отменён / отклонён | `CANCELLED` (без возврата) или `REFUNDED` (после возврата) |
