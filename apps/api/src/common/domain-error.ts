export const domainErrorMessages = {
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
} as const;

export type DomainErrorCode = keyof typeof domainErrorMessages;

export class DomainError extends Error {
  constructor(
    public readonly code: DomainErrorCode,
    message?: string,
    public readonly details?: Record<string, string[]>,
  ) {
    super(message ?? domainErrorMessages[code]);
    this.name = 'DomainError';
  }
}
