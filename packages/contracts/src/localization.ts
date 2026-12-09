import { OrderStatus, PaymentStatus, Role } from './index.js';

export const orderStatusLabels: Record<OrderStatus, string> = {
  CREATED: 'Создан',
  PENDING_PAYMENT: 'Ожидает оплаты',
  PAYMENT_FAILED: 'Ошибка оплаты',
  PENDING_CONFIRMATION: 'Ожидает подтверждения',
  CONFIRMED: 'Подтверждён',
  COOKING: 'Готовится',
  QUALITY_CHECK: 'Проверка качества',
  REQUIRES_RESOLUTION: 'Требуется решение проблемы',
  PACKAGING: 'Упаковывается',
  READY: 'Готов',
  DELIVERING: 'Доставляется',
  COMPLETED: 'Выполнен',
  REJECTED: 'Отклонён',
  CANCELLED: 'Отменён',
};

export const paymentStatusLabels: Record<PaymentStatus, string> = {
  PENDING: 'Ожидает оплаты',
  DEFERRED: 'Оплата при получении',
  PROCESSING: 'Обрабатывается',
  PAID: 'Оплачен',
  FAILED: 'Ошибка оплаты',
  REFUND_PENDING: 'Возврат обрабатывается',
  REFUNDED: 'Средства возвращены',
  REFUND_FAILED: 'Ошибка возврата',
};

export const roleLabels: Record<Role, string> = {
  CUSTOMER: 'Покупатель',
  ADMIN: 'Администратор',
  KITCHEN: 'Сотрудник кухни',
  COURIER: 'Курьер',
};

export const apiErrorMessages: Record<string, string> = {
  INVALID_CONTACT_DATA: 'Проверьте контактные данные.',
  PRODUCT_UNAVAILABLE: 'Выбранный товар сейчас недоступен.',
  INVALID_PRODUCT_CONFIGURATION: 'Некорректная конфигурация товара.',
  DELIVERY_ZONE_UNAVAILABLE: 'По этому адресу доставка недоступна.',
  CART_PRICE_CHANGED: 'Стоимость изменилась. Проверьте новый расчёт.',
  INVALID_ORDER_TRANSITION: 'Это действие недоступно в текущем состоянии заказа.',
  PAYMENT_FAILED: 'Оплата не прошла. Повторите попытку или выберите другой способ.',
  REFUND_ALREADY_PROCESSED: 'Возврат по этому заказу уже выполнен.',
  ACCESS_DENIED: 'У вас нет доступа к этой операции.',
  RESOURCE_CONFLICT: 'Заказ был изменён другим пользователем. Обновите данные.',
  VALIDATION_FAILED: 'Проверьте правильность введённых данных.',
  NOT_FOUND: 'Запрошенные данные не найдены.',
  UNAUTHORIZED: 'Необходимо войти в аккаунт.',
};
