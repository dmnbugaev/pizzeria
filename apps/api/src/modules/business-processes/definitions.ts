/**
 * Метаданные BPMN 2.0 процессов Anime Pizza и привязка элементов диаграмм
 * к backend-операциям и состояниям заказа.
 *
 * Источники диаграмм: docs/diagrams/order-processing.bpmn,
 * docs/diagrams/order-fulfillment.bpmn. Файл не читает XML с диска и не
 * содержит fs-вызовов, чтобы модуль можно было безопасно импортировать
 * и в браузерный бандл (просмотр схем через bpmn-js, UC-A5).
 */

/** Состояния заказа по ADR-003 (docs/architecture-decisions.md). */
export type OrderState =
  | 'CREATED'
  | 'PENDING_PAYMENT'
  | 'PAYMENT_FAILED'
  | 'PENDING_CONFIRMATION'
  | 'CONFIRMED'
  | 'COOKING'
  | 'QUALITY_CHECK'
  | 'REQUIRES_RESOLUTION'
  | 'PACKAGING'
  | 'READY'
  | 'DELIVERING'
  | 'COMPLETED'
  | 'REJECTED'
  | 'CANCELLED';

export const ORDER_STATES: readonly OrderState[] = [
  'CREATED',
  'PENDING_PAYMENT',
  'PAYMENT_FAILED',
  'PENDING_CONFIRMATION',
  'CONFIRMED',
  'COOKING',
  'QUALITY_CHECK',
  'REQUIRES_RESOLUTION',
  'PACKAGING',
  'READY',
  'DELIVERING',
  'COMPLETED',
  'REJECTED',
  'CANCELLED',
];

/** Метаданные одного BPMN-процесса (definition). */
export interface BpmnProcessDefinitionMeta {
  /** Стабильный ключ процесса в API. */
  readonly key: string;
  /** id элемента bpmn:process в XML. */
  readonly processId: string;
  /** id элемента bpmn:collaboration в XML. */
  readonly collaborationId: string;
  /** Русскоязычное имя процесса. */
  readonly name: string;
  /** Путь к BPMN XML относительно корня репозитория. */
  readonly fileName: string;
  /** Участники (пулы) диаграммы. */
  readonly participants: readonly string[];
  /** Дорожки основного пула. */
  readonly lanes: readonly string[];
  readonly description: string;
}

/** Тип backend-операции, стоящей за элементом BPMN. */
export type BpmnOperationType =
  | 'ui' // действие пользователя в интерфейсе
  | 'service' // автоматическая серверная операция/расчёт
  | 'payment' // платёжная операция (демо-шлюз)
  | 'notification' // уведомление покупателя
  | 'persistence' // запись в БД
  | 'state-transition' // перевод заказа в новое состояние
  | 'decision' // шлюз: вычисление условия
  | 'manual'; // ручная операция сотрудника вне системы

/** Привязка элемента BPMN к backend-операции и состоянию заказа. */
export interface BpmnElementOperationMapping {
  /** Стабильный id элемента BPMN (bpmn:flowNode / bpmn:sequenceFlow). */
  readonly elementId: string;
  /** Исходная русскоязычная подпись элемента. */
  readonly elementName: string;
  /** Дорожка/пул, которому принадлежит элемент. */
  readonly lane: string;
  /** Русскоязычное описание backend-операции. */
  readonly operation: string;
  readonly operationType: BpmnOperationType;
  /** Состояние заказа после выполнения операции; null — состояние не меняется. */
  readonly orderState: OrderState | null;
  readonly notes?: string;
}

export const ORDER_PROCESSING_DEFINITION: BpmnProcessDefinitionMeta = {
  key: 'order-processing',
  processId: 'Process_OrderProcessing',
  collaborationId: 'Collaboration_OrderProcessing',
  name: 'Оформление и обработка заказа',
  fileName: 'docs/diagrams/order-processing.bpmn',
  participants: ['Оформление заказа'],
  lanes: ['Покупатель', 'Администратор'],
  description:
    'БПМН 1: покупатель собирает корзину, оформляет заказ, выбирает способ получения и оплаты; администратор проверяет возможность выполнения и подтверждает заказ (CONFIRMED) либо отклоняет его с возвратом средств.',
};

export const ORDER_FULFILLMENT_DEFINITION: BpmnProcessDefinitionMeta = {
  key: 'order-fulfillment',
  processId: 'Process_OrderFulfillment',
  collaborationId: 'Collaboration_OrderFulfillment',
  name: 'Приготовление и выполнение заказа',
  fileName: 'docs/diagrams/order-fulfillment.bpmn',
  participants: ['Выполнение заказа', 'Клиент'],
  lanes: ['Кухня', 'Администратор', 'Курьер'],
  description:
    'БПМН 2: кухня готовит заказ (COOKING/PREPARING) с контролем качества, администратор решает проблемы и организует выдачу или доставку, курьер доставляет; завершение — COMPLETED либо отмена с возвратом средств.',
};

export const BPMN_PROCESS_DEFINITIONS: readonly BpmnProcessDefinitionMeta[] = [
  ORDER_PROCESSING_DEFINITION,
  ORDER_FULFILLMENT_DEFINITION,
];

/** Маппинг элементов процесса «Оформление и обработка заказа» (БПМН 1). */
export const ORDER_PROCESSING_ELEMENT_MAPPINGS: readonly BpmnElementOperationMapping[] = [
  {
    elementId: 'StartEvent_PokupkaPizza',
    elementName: 'Покупка пиццы',
    lane: 'Покупатель',
    operation: 'Покупатель открывает витрину приложения',
    operationType: 'ui',
    orderState: null,
  },
  {
    elementId: 'Task_ZagruzkaKataloga',
    elementName: 'Загрузка каталога',
    lane: 'Покупатель',
    operation: 'GET /api/v1/catalog — загрузка каталога пицц',
    operationType: 'service',
    orderState: null,
  },
  {
    elementId: 'Task_VybratPizzu',
    elementName: 'Выбрать пиццу со всеми уточнениями',
    lane: 'Покупатель',
    operation: 'Выбор пиццы, размера, теста, добавок и удаляемых ингредиентов в UI',
    operationType: 'ui',
    orderState: null,
  },
  {
    elementId: 'Task_RaschetStoimostiPozicii',
    elementName: 'Расчёт стоимости позиции',
    lane: 'Покупатель',
    operation: 'Расчёт цены позиции с учётом модификаторов (целые копейки, BR-1)',
    operationType: 'service',
    orderState: null,
  },
  {
    elementId: 'Task_DobavitPoziciu',
    elementName: 'Добавить позицию в корзину',
    lane: 'Покупатель',
    operation: 'Добавление позиции в корзину (client-side cart)',
    operationType: 'ui',
    orderState: null,
  },
  {
    elementId: 'Task_RaschetStoimostiKorziny',
    elementName: 'Расчёт стоимости корзины',
    lane: 'Покупатель',
    operation: 'Пересчёт стоимости корзины с промокодом и скидками',
    operationType: 'service',
    orderState: null,
  },
  {
    elementId: 'Gateway_DobavitEshe',
    elementName: 'Добавить ещё позицию?',
    lane: 'Покупатель',
    operation: 'Решение покупателя: addMoreItems (Да — возврат к выбору пиццы)',
    operationType: 'decision',
    orderState: null,
  },
  {
    elementId: 'Task_OformitZakaz',
    elementName: 'Оформить заказ',
    lane: 'Покупатель',
    operation: 'Переход к оформлению заказа (checkout)',
    operationType: 'ui',
    orderState: null,
  },
  {
    elementId: 'Task_VvestiKontakty',
    elementName: 'Ввести контактные данные',
    lane: 'Покупатель',
    operation: 'Ввод имени и телефона покупателя',
    operationType: 'ui',
    orderState: null,
  },
  {
    elementId: 'Task_ProverkaDannyh',
    elementName: 'Проверка корректности данных',
    lane: 'Покупатель',
    operation: 'Валидация контактных данных (Zod-схема на API)',
    operationType: 'service',
    orderState: null,
  },
  {
    elementId: 'Gateway_DannyeKorrektny',
    elementName: 'Данные корректны?',
    lane: 'Покупатель',
    operation: 'Результат валидации: contactDataValid (Нет — повторный ввод)',
    operationType: 'decision',
    orderState: null,
  },
  {
    elementId: 'Task_VybratSposobPolucheniya',
    elementName: 'Выбрать способ получения',
    lane: 'Покупатель',
    operation: 'Выбор способа получения: доставка или самовывоз',
    operationType: 'ui',
    orderState: null,
  },
  {
    elementId: 'Gateway_SposobPolucheniya',
    elementName: 'Как получить заказ?',
    lane: 'Покупатель',
    operation: "Ветвление по receivingMethod: 'DELIVERY' | 'PICKUP'",
    operationType: 'decision',
    orderState: null,
  },
  {
    elementId: 'Task_UkazatAdres',
    elementName: 'Указать адрес доставки',
    lane: 'Покупатель',
    operation: 'Ввод адреса доставки',
    operationType: 'ui',
    orderState: null,
  },
  {
    elementId: 'Task_ProverkaZony',
    elementName: 'Проверка зоны доставки',
    lane: 'Покупатель',
    operation: 'Проверка вхождения адреса в зону доставки',
    operationType: 'service',
    orderState: null,
  },
  {
    elementId: 'Gateway_AdresVZone',
    elementName: 'Адрес в зоне доставки?',
    lane: 'Покупатель',
    operation: 'Результат проверки зоны: addressInDeliveryZone (Нет — повторный ввод адреса)',
    operationType: 'decision',
    orderState: null,
  },
  {
    elementId: 'Task_NulevayaDostavka',
    elementName: 'Установка нулевой стоимости доставки',
    lane: 'Покупатель',
    operation: 'Фиксация стоимости доставки = 0 для самовывоза',
    operationType: 'service',
    orderState: null,
  },
  {
    elementId: 'Task_RaschetDostavki',
    elementName: 'Расчёт стоимости доставки',
    lane: 'Покупатель',
    operation: 'Расчёт стоимости доставки по зоне/тарифу',
    operationType: 'service',
    orderState: null,
  },
  {
    elementId: 'Task_RaschetItogovoy',
    elementName: 'Расчёт итоговой стоимости',
    lane: 'Покупатель',
    operation: 'Расчёт итоговой стоимости заказа (quote, TTL 10 минут, BR-3)',
    operationType: 'service',
    orderState: null,
  },
  {
    elementId: 'Task_RaschetVremeni',
    elementName: 'Расчёт прогнозируемого времени выполнения',
    lane: 'Покупатель',
    operation: 'Прогноз времени выполнения математической моделью (модуль mathematical-model)',
    operationType: 'service',
    orderState: null,
  },
  {
    elementId: 'Task_OtobrazhenieRezultata',
    elementName: 'Отображение результата модели',
    lane: 'Покупатель',
    operation: 'Показ покупателю итоговой стоимости и прогнозируемого времени',
    operationType: 'ui',
    orderState: null,
    notes: 'Подпись источника сохранена; вероятно, имелось в виду «результата расчёта».',
  },
  {
    elementId: 'Task_PodtverditZakaz',
    elementName: 'Подтвердить заказ',
    lane: 'Покупатель',
    operation: 'Подтверждение заказа покупателем (POST /api/v1/orders)',
    operationType: 'ui',
    orderState: null,
  },
  {
    elementId: 'Task_SozdanieZakaza',
    elementName: 'Создание заказа в базе данных',
    lane: 'Покупатель',
    operation: 'Создание заказа в БД, присвоение номера',
    operationType: 'persistence',
    orderState: 'CREATED',
  },
  {
    elementId: 'Gateway_ProdolzhitOformlenie',
    elementName: 'Продолжить оформление?',
    lane: 'Покупатель',
    operation: 'Решение покупателя: continueCheckout (Нет — отмена созданного заказа)',
    operationType: 'decision',
    orderState: null,
  },
  {
    elementId: 'EndEvent_ZakazOtmenyen',
    elementName: 'Заказ отменён',
    lane: 'Покупатель',
    operation: 'Отмена заказа покупателем на этапе оформления',
    operationType: 'state-transition',
    orderState: 'CANCELLED',
  },
  {
    elementId: 'Task_VybratSposobOplaty',
    elementName: 'Выбрать способ оплаты',
    lane: 'Покупатель',
    operation: 'Выбор способа оплаты: онлайн или при получении',
    operationType: 'ui',
    orderState: 'PENDING_PAYMENT',
  },
  {
    elementId: 'Gateway_SposobOplaty',
    elementName: 'Как оплатить заказ?',
    lane: 'Покупатель',
    operation: "Ветвление по paymentMethod: 'ONLINE' | 'ON_RECEIPT'",
    operationType: 'decision',
    orderState: null,
  },
  {
    elementId: 'Task_OplataOnline',
    elementName: 'Оплата через платёжный сервис',
    lane: 'Покупатель',
    operation: 'Оплата через демо-шлюз платёжного сервиса',
    operationType: 'payment',
    orderState: null,
  },
  {
    elementId: 'Task_ObrabotkaPlatezha',
    elementName: 'Обработка платежа',
    lane: 'Покупатель',
    operation: 'Обработка результата платежа демо-шлюзом',
    operationType: 'payment',
    orderState: null,
  },
  {
    elementId: 'Gateway_OplataProshla',
    elementName: 'Оплата прошла?',
    lane: 'Покупатель',
    operation: 'Результат платежа: paymentSucceeded (Нет — повторная попытка)',
    operationType: 'decision',
    orderState: null,
  },
  {
    elementId: 'Task_PovtoritPopytku',
    elementName: 'Повторить попытку оплаты',
    lane: 'Покупатель',
    operation: 'Повторная попытка оплаты (фиксация PAYMENT_FAILED до успеха)',
    operationType: 'payment',
    orderState: 'PAYMENT_FAILED',
  },
  {
    elementId: 'Task_FiksaciaOtlozhennoy',
    elementName: 'Фиксация отложенной оплаты',
    lane: 'Покупатель',
    operation: 'Фиксация оплаты при получении; заказ остаётся неоплаченным до выдачи',
    operationType: 'persistence',
    orderState: 'PENDING_PAYMENT',
  },
  {
    elementId: 'Task_ProveritVozmozhnost',
    elementName: 'Проверить возможность выполнения заказа',
    lane: 'Администратор',
    operation: 'Администратор проверяет наличие ингредиентов и загрузку кухни',
    operationType: 'manual',
    orderState: null,
    notes: 'Вход в дорожку администратора: после успешной онлайн-оплаты (PAID) или фиксации отложенной оплаты.',
  },
  {
    elementId: 'Gateway_MozhnoVypolnit',
    elementName: 'Можно выполнить заказ?',
    lane: 'Администратор',
    operation: 'Решение администратора: canFulfillOrder',
    operationType: 'decision',
    orderState: null,
  },
  {
    elementId: 'Task_OtklonitZakaz',
    elementName: 'Отклонить заказ',
    lane: 'Администратор',
    operation: 'Отклонение заказа администратором',
    operationType: 'state-transition',
    orderState: 'CANCELLED',
  },
  {
    elementId: 'Gateway_ZakazOplachen',
    elementName: 'Заказ оплачен?',
    lane: 'Администратор',
    operation: 'Проверка факта оплаты: orderPaid (Да — требуется возврат)',
    operationType: 'decision',
    orderState: null,
  },
  {
    elementId: 'Task_VozvratSredstv',
    elementName: 'Возврат средств',
    lane: 'Администратор',
    operation: 'Возврат средств через демо-шлюз',
    operationType: 'payment',
    orderState: 'CANCELLED',
  },
  {
    elementId: 'EndEvent_ZakazOtklonen_Refund',
    elementName: 'Заказ отклонён',
    lane: 'Администратор',
    operation: 'Завершение: заказ отклонён после возврата средств',
    operationType: 'state-transition',
    orderState: 'CANCELLED',
  },
  {
    elementId: 'EndEvent_ZakazOtklonen',
    elementName: 'Заказ отклонён',
    lane: 'Администратор',
    operation: 'Завершение: заказ отклонён без возврата (не был оплачен)',
    operationType: 'state-transition',
    orderState: 'CANCELLED',
  },
  {
    elementId: 'Task_PodtverditZakazAdmin',
    elementName: 'Подтвердить заказ',
    lane: 'Администратор',
    operation: 'Подтверждение заказа администратором',
    operationType: 'manual',
    orderState: null,
  },
  {
    elementId: 'Task_SostoyanieConfirmed',
    elementName: 'Изменение состояния на CONFIRMED',
    lane: 'Администратор',
    operation: 'Перевод заказа в состояние CONFIRMED',
    operationType: 'state-transition',
    orderState: 'CONFIRMED',
  },
  {
    elementId: 'Task_OpovesheniePokupatelya',
    elementName: 'Оповещение покупателя',
    lane: 'Администратор',
    operation: 'Уведомление покупателя о подтверждении заказа',
    operationType: 'notification',
    orderState: null,
  },
  {
    elementId: 'Task_PeredachaNaKuhnyu',
    elementName: 'Передача заказа на кухню',
    lane: 'Администратор',
    operation: 'Постановка заказа в очередь кухни; запускает процесс «Приготовление и выполнение заказа»',
    operationType: 'service',
    orderState: null,
  },
  {
    elementId: 'EndEvent_ZakazPeredan',
    elementName: 'Заказ передан на приготовление',
    lane: 'Администратор',
    operation: 'Завершение процесса оформления; далее БПМН 2 (стартовое событие «Заказ получен»)',
    operationType: 'service',
    orderState: 'CONFIRMED',
  },
];

/** Маппинг элементов процесса «Приготовление и выполнение заказа» (БПМН 2). */
export const ORDER_FULFILLMENT_ELEMENT_MAPPINGS: readonly BpmnElementOperationMapping[] = [
  {
    elementId: 'StartEvent_ZakazPoluchen',
    elementName: 'Заказ получен',
    lane: 'Кухня',
    operation: 'Сообщение о постановке заказа в работу из процесса оформления (БПМН 1)',
    operationType: 'service',
    orderState: 'CONFIRMED',
  },
  {
    elementId: 'Task_IzuchitInformaciu',
    elementName: 'Изучить информацию о заказе',
    lane: 'Кухня',
    operation: 'Повар просматривает состав и уточнения заказа',
    operationType: 'manual',
    orderState: null,
  },
  {
    elementId: 'Task_PrinyatVRabotu',
    elementName: 'Принять заказ в работу',
    lane: 'Кухня',
    operation: 'Кухня принимает заказ в работу',
    operationType: 'manual',
    orderState: null,
  },
  {
    elementId: 'Gateway_VozmozhnoPrigotovit',
    elementName: 'Возможно приготовить заказ?',
    lane: 'Кухня',
    operation: 'Оценка возможности приготовления: cookingPossible (Нет — эскалация администратору)',
    operationType: 'decision',
    orderState: null,
  },
  {
    elementId: 'Task_SostoyanieCooking',
    elementName: 'Изменить состояние на COOKING',
    lane: 'Кухня',
    operation: 'Перевод заказа в состояние готовки',
    operationType: 'state-transition',
    orderState: 'COOKING',
    notes: 'Подпись источника «COOKING» соответствует доменному состоянию PREPARING.',
  },
  {
    elementId: 'Task_PrigotovitPiccu',
    elementName: 'Приготовить пиццу',
    lane: 'Кухня',
    operation: 'Приготовление позиций заказа',
    operationType: 'manual',
    orderState: null,
  },
  {
    elementId: 'Task_ProveritKachestvo',
    elementName: 'Проверить качество заказа',
    lane: 'Кухня',
    operation: 'Контроль качества приготовленного заказа',
    operationType: 'manual',
    orderState: null,
  },
  {
    elementId: 'Gateway_Sootvetstvuet',
    elementName: 'Заказ соответствует требованиям?',
    lane: 'Кухня',
    operation: 'Результат контроля качества: qualityOk (Нет — цикл переделки)',
    operationType: 'decision',
    orderState: null,
  },
  {
    elementId: 'Task_UpakovatZakaz',
    elementName: 'Упаковать заказ',
    lane: 'Кухня',
    operation: 'Упаковка заказа',
    operationType: 'manual',
    orderState: null,
  },
  {
    elementId: 'Task_SostoyanieReady',
    elementName: 'Изменить состояние на READY',
    lane: 'Кухня',
    operation: 'Перевод заказа в состояние готовности к выдаче',
    operationType: 'state-transition',
    orderState: 'READY',
    notes: 'Подпись источника «READY» соответствует доменному состоянию READY_FOR_DISPATCH.',
  },
  {
    elementId: 'Task_IzuchitProblemu',
    elementName: 'Изучить проблему',
    lane: 'Администратор',
    operation: 'Администратор изучает проблему приготовления',
    operationType: 'manual',
    orderState: null,
  },
  {
    elementId: 'IntermediateThrow_SoobshitOProbleme',
    elementName: 'Сообщить покупателю о проблеме',
    lane: 'Администратор',
    operation: 'Уведомление покупателя о проблеме с заказом (message flow к пулу «Клиент»)',
    operationType: 'notification',
    orderState: null,
  },
  {
    elementId: 'IntermediateCatch_PoluchitReshenie',
    elementName: 'Получить решение покупателя',
    lane: 'Администратор',
    operation: 'Ожидание решения покупателя (message flow от пула «Клиент»)',
    operationType: 'notification',
    orderState: null,
  },
  {
    elementId: 'Gateway_ProblemaReshena',
    elementName: 'Проблема решена?',
    lane: 'Администратор',
    operation: 'Итог согласования: problemResolved (Да — повторная попытка на кухне)',
    operationType: 'decision',
    orderState: null,
  },
  {
    elementId: 'Task_PeredatNaKuhnyu',
    elementName: 'Передать заказ на кухню',
    lane: 'Администратор',
    operation: 'Возврат заказа на кухню для повторной попытки приготовления',
    operationType: 'manual',
    orderState: null,
  },
  {
    elementId: 'Task_OtmenitZakaz_Admin',
    elementName: 'Отменить заказ',
    lane: 'Администратор',
    operation: 'Отмена заказа при неразрешимой проблеме',
    operationType: 'state-transition',
    orderState: 'CANCELLED',
    notes: 'Совместимая интерпретация: при оплаченном заказе далее инициируется возврат средств.',
  },
  {
    elementId: 'Gateway_ZakazOplachen_Admin',
    elementName: 'Заказ оплачен?',
    lane: 'Администратор',
    operation: 'Проверка факта оплаты: orderPaid',
    operationType: 'decision',
    orderState: null,
  },
  {
    elementId: 'Task_VozvratSredstv_Admin',
    elementName: 'Инициировать возврат средств',
    lane: 'Администратор',
    operation: 'Возврат средств через демо-шлюз',
    operationType: 'payment',
    orderState: 'CANCELLED',
  },
  {
    elementId: 'EndEvent_ZakazOtmenen_Admin_Refund',
    elementName: 'Заказ отменён',
    lane: 'Администратор',
    operation: 'Завершение: заказ отменён после возврата средств',
    operationType: 'state-transition',
    orderState: 'CANCELLED',
  },
  {
    elementId: 'EndEvent_ZakazOtmenen_Admin',
    elementName: 'Заказ отменён',
    lane: 'Администратор',
    operation: 'Завершение: заказ отменён без возврата',
    operationType: 'state-transition',
    orderState: 'CANCELLED',
  },
  {
    elementId: 'Task_UvedomitOGotovnosti',
    elementName: 'Уведомить покупателя о готовности',
    lane: 'Администратор',
    operation: 'Уведомление покупателя о готовности заказа',
    operationType: 'notification',
    orderState: null,
  },
  {
    elementId: 'Gateway_SposobPolucheniyaFul',
    elementName: 'Какой способ получения выбран?',
    lane: 'Администратор',
    operation: "Ветвление по receivingMethod: 'DELIVERY' | 'PICKUP'",
    operationType: 'decision',
    orderState: null,
  },
  {
    elementId: 'Task_NaznachitKuriera',
    elementName: 'Назначить курьера',
    lane: 'Администратор',
    operation: 'Назначение курьера на доставку (UC-A3)',
    operationType: 'manual',
    orderState: 'DELIVERING',
  },
  {
    elementId: 'Task_SostoyanieDelivering',
    elementName: 'Изменить состояние на DELIVERING',
    lane: 'Администратор',
    operation: 'Перевод заказа в состояние доставки',
    operationType: 'state-transition',
    orderState: 'DELIVERING',
  },
  {
    elementId: 'Gateway_DostavkaVozmozhna',
    elementName: 'Доставка возможна?',
    lane: 'Администратор',
    operation: 'Оценка возможности доставки: deliveryPossible (Нет — отмена с проверкой оплаты)',
    operationType: 'decision',
    orderState: null,
  },
  {
    elementId: 'Task_OtmenitZakaz_Dostavka',
    elementName: 'Отменить заказ',
    lane: 'Администратор',
    operation: 'Отмена заказа при невозможности доставки',
    operationType: 'state-transition',
    orderState: 'CANCELLED',
  },
  {
    elementId: 'Gateway_ZakazOplachen_Dostavka',
    elementName: 'Заказ оплачен?',
    lane: 'Администратор',
    operation: 'Проверка факта оплаты: orderPaid',
    operationType: 'decision',
    orderState: null,
  },
  {
    elementId: 'Task_VozvratSredstv_Dostavka',
    elementName: 'Инициировать возврат средств',
    lane: 'Администратор',
    operation: 'Возврат средств через демо-шлюз',
    operationType: 'payment',
    orderState: 'CANCELLED',
  },
  {
    elementId: 'EndEvent_ZakazOtmenen_Dostavka_Refund',
    elementName: 'Заказ отменён',
    lane: 'Администратор',
    operation: 'Завершение: заказ отменён после возврата средств',
    operationType: 'state-transition',
    orderState: 'CANCELLED',
  },
  {
    elementId: 'EndEvent_ZakazOtmenen_Dostavka',
    elementName: 'Заказ отменён',
    lane: 'Администратор',
    operation: 'Завершение: заказ отменён без возврата',
    operationType: 'state-transition',
    orderState: 'CANCELLED',
  },
  {
    elementId: 'Task_ProveritNomerZakaza',
    elementName: 'Проверить номер заказа',
    lane: 'Администратор',
    operation: 'Проверка номера заказа при самовывозе',
    operationType: 'manual',
    orderState: null,
  },
  {
    elementId: 'Gateway_OplataPriPoluchenii_Samovyvoz',
    elementName: 'Оплата при получении?',
    lane: 'Администратор',
    operation: 'Проверка способа оплаты: paymentOnReceipt',
    operationType: 'decision',
    orderState: null,
  },
  {
    elementId: 'Task_PrinyatOplatu_Samovyvoz',
    elementName: 'Принять оплату',
    lane: 'Администратор',
    operation: 'Приём оплаты при выдаче (демо-шлюз/наличные)',
    operationType: 'payment',
    orderState: null,
  },
  {
    elementId: 'Gateway_Uspeshno_Samovyvoz',
    elementName: 'Успешно?',
    lane: 'Администратор',
    operation: 'Результат оплаты при получении: paymentSucceeded',
    operationType: 'decision',
    orderState: null,
  },
  {
    elementId: 'Task_PeredatZakaz_Samovyvoz',
    elementName: 'Передать заказ покупателю',
    lane: 'Администратор',
    operation: 'Выдача заказа покупателю',
    operationType: 'manual',
    orderState: 'PENDING_CONFIRMATION',
  },
  {
    elementId: 'Task_PodtverditVydachu',
    elementName: 'Подтвердить выдачу заказа',
    lane: 'Администратор',
    operation: 'Подтверждение выдачи; фиксация завершения заказа при самовывозе',
    operationType: 'state-transition',
    orderState: 'COMPLETED',
    notes: 'Ветка самовывоза завершает заказ без отдельных шагов фиксации времени (см. docs/bpmn-analysis.md).',
  },
  {
    elementId: 'EndEvent_ProcesOkonchen',
    elementName: 'Процесс окончен',
    lane: 'Администратор',
    operation: 'Завершение процесса выполнения заказа (самовывоз)',
    operationType: 'service',
    orderState: 'COMPLETED',
  },
  {
    elementId: 'Task_OtmenitZakaz_Samovyvoz',
    elementName: 'Отменить заказ',
    lane: 'Администратор',
    operation: 'Отмена заказа при неуспешной оплате на выдаче',
    operationType: 'state-transition',
    orderState: 'CANCELLED',
    notes: 'Совместимая интерпретация: оплата не прошла, поэтому обычно возврат не требуется (ветка «Заказ оплачен?» = Нет).',
  },
  {
    elementId: 'Gateway_ZakazOplachen_Samovyvoz',
    elementName: 'Заказ оплачен?',
    lane: 'Администратор',
    operation: 'Проверка факта оплаты: orderPaid',
    operationType: 'decision',
    orderState: null,
  },
  {
    elementId: 'Task_VozvratSredstv_Samovyvoz',
    elementName: 'Инициировать возврат средств',
    lane: 'Администратор',
    operation: 'Возврат средств через демо-шлюз (при частично/ранее оплаченном заказе)',
    operationType: 'payment',
    orderState: 'CANCELLED',
  },
  {
    elementId: 'EndEvent_ZakazOtmenen_Samovyvoz_Refund',
    elementName: 'Заказ отменён',
    lane: 'Администратор',
    operation: 'Завершение: заказ отменён после возврата средств',
    operationType: 'state-transition',
    orderState: 'CANCELLED',
  },
  {
    elementId: 'EndEvent_ZakazOtmenen_Samovyvoz',
    elementName: 'Заказ отменён',
    lane: 'Администратор',
    operation: 'Завершение: заказ отменён без возврата',
    operationType: 'state-transition',
    orderState: 'CANCELLED',
  },
  {
    elementId: 'Task_DostavitZakaz',
    elementName: 'Доставить заказ',
    lane: 'Курьер',
    operation: 'Курьер доставляет заказ по адресу',
    operationType: 'manual',
    orderState: 'DELIVERING',
    notes: 'Выезд курьера соответствует PICKED_UP; доставка в пути — DELIVERING.',
  },
  {
    elementId: 'Gateway_OplataPriPoluchenii_Dostavka',
    elementName: 'Оплата при получении?',
    lane: 'Курьер',
    operation: 'Проверка способа оплаты: paymentOnReceipt',
    operationType: 'decision',
    orderState: null,
  },
  {
    elementId: 'Task_PrinyatOplatu_Dostavka',
    elementName: 'Принять оплату',
    lane: 'Курьер',
    operation: 'Приём оплаты курьером при вручении',
    operationType: 'payment',
    orderState: null,
  },
  {
    elementId: 'Gateway_Uspeshno_Dostavka',
    elementName: 'Успешно?',
    lane: 'Курьер',
    operation: 'Результат оплаты при получении: paymentSucceeded',
    operationType: 'decision',
    orderState: null,
  },
  {
    elementId: 'Task_PeredatZakaz_Dostavka',
    elementName: 'Передать заказ покупателю',
    lane: 'Курьер',
    operation: 'Вручение заказа покупателю',
    operationType: 'manual',
    orderState: 'COMPLETED',
  },
  {
    elementId: 'Task_PodtverditDostavku',
    elementName: 'Подтвердить выполнение доставки',
    lane: 'Курьер',
    operation: 'Подтверждение доставки курьером в приложении',
    operationType: 'manual',
    orderState: 'COMPLETED',
  },
  {
    elementId: 'Task_ZafiksirovatRezultat',
    elementName: 'Зафиксировать результат оплаты',
    lane: 'Курьер',
    operation: 'Фиксация итогового статуса оплаты заказа',
    operationType: 'persistence',
    orderState: 'PENDING_CONFIRMATION',
    notes: 'Цепочка завершения доставки отображена в дорожке «Курьер» по источнику; фактически выполняется системой.',
  },
  {
    elementId: 'Task_SostoyanieCompleted',
    elementName: 'Изменить состояние на COMPLETED',
    lane: 'Курьер',
    operation: 'Перевод заказа в финальное состояние COMPLETED',
    operationType: 'state-transition',
    orderState: 'COMPLETED',
  },
  {
    elementId: 'Task_SohranitVremya',
    elementName: 'Сохранить фактическое время выполнения',
    lane: 'Курьер',
    operation: 'Сохранение фактического времени выполнения для обучения/калибровки модели прогноза',
    operationType: 'persistence',
    orderState: null,
  },
  {
    elementId: 'Task_ObnovitDannye',
    elementName: 'Обновить данные заказа в базе данных',
    lane: 'Курьер',
    operation: 'Финальное обновление данных заказа в БД',
    operationType: 'persistence',
    orderState: null,
  },
  {
    elementId: 'Task_UvedomitOZavershenii',
    elementName: 'Уведомить покупателя о завершении',
    lane: 'Курьер',
    operation: 'Уведомление покупателя о завершении заказа',
    operationType: 'notification',
    orderState: null,
  },
  {
    elementId: 'EndEvent_ZakazVypolnen',
    elementName: 'Заказ выполнен',
    lane: 'Курьер',
    operation: 'Завершение процесса выполнения заказа (доставка)',
    operationType: 'service',
    orderState: 'COMPLETED',
  },
  {
    elementId: 'Task_OtmenitZakaz_Kurier',
    elementName: 'Отменить заказ',
    lane: 'Курьер',
    operation: 'Отмена заказа при неуспешной оплате на вручении',
    operationType: 'state-transition',
    orderState: 'CANCELLED',
    notes: 'Совместимая интерпретация, аналогично самовывозу: возврат только если заказ уже оплачен.',
  },
  {
    elementId: 'Gateway_ZakazOplachen_Kurier',
    elementName: 'Заказ оплачен?',
    lane: 'Курьер',
    operation: 'Проверка факта оплаты: orderPaid',
    operationType: 'decision',
    orderState: null,
  },
  {
    elementId: 'Task_VozvratSredstv_Kurier',
    elementName: 'Инициировать возврат средств',
    lane: 'Курьер',
    operation: 'Возврат средств через демо-шлюз (при частично/ранее оплаченном заказе)',
    operationType: 'payment',
    orderState: 'CANCELLED',
  },
  {
    elementId: 'EndEvent_ZakazOtmenen_Kurier_Refund',
    elementName: 'Заказ отменён',
    lane: 'Курьер',
    operation: 'Завершение: заказ отменён после возврата средств',
    operationType: 'state-transition',
    orderState: 'CANCELLED',
  },
  {
    elementId: 'EndEvent_ZakazOtmenen_Kurier',
    elementName: 'Заказ отменён',
    lane: 'Курьер',
    operation: 'Завершение: заказ отменён без возврата',
    operationType: 'state-transition',
    orderState: 'CANCELLED',
  },
];

/** Маппинг элементов по ключу процесса (BpmnProcessDefinitionMeta.key). */
export const BPMN_ELEMENT_MAPPINGS: Readonly<Record<string, readonly BpmnElementOperationMapping[]>> = {
  [ORDER_PROCESSING_DEFINITION.key]: ORDER_PROCESSING_ELEMENT_MAPPINGS,
  [ORDER_FULFILLMENT_DEFINITION.key]: ORDER_FULFILLMENT_ELEMENT_MAPPINGS,
};

/** Найти маппинг элемента по ключу процесса и id элемента BPMN. */
export function findElementMapping(
  processKey: string,
  elementId: string,
): BpmnElementOperationMapping | undefined {
  return BPMN_ELEMENT_MAPPINGS[processKey]?.find((mapping) => mapping.elementId === elementId);
}
