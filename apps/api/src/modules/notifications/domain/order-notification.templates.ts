import { formatRub } from '@anime-pizza/shared';

/** Типы событий заказа, по которым отправляются уведомления. */
export type OrderEventType =
  | 'ORDER_PLACED'
  | 'ORDER_CONFIRMED'
  | 'PAYMENT_SUCCEEDED'
  | 'PAYMENT_FAILED'
  | 'ORDER_COOKING'
  | 'ORDER_READY'
  | 'ORDER_DELIVERING'
  | 'ORDER_COMPLETED'
  | 'ORDER_CANCELLED';

export interface OrderNotificationContext {
  readonly orderNumber: string;
  readonly totalMinor?: number;
  readonly reason?: string;
}

export interface RenderedNotification {
  readonly title: string;
  readonly body: string;
}

function totalSuffix(totalMinor: number | undefined): string {
  return totalMinor !== undefined ? ` на сумму ${formatRub(totalMinor)}` : '';
}

/**
 * Русскоязычные шаблоны уведомлений по событиям заказа.
 * Чистые функции — без побочных эффектов.
 */
export function renderOrderNotification(
  eventType: OrderEventType,
  context: OrderNotificationContext,
): RenderedNotification {
  const order = `Заказ №${context.orderNumber}`;
  switch (eventType) {
    case 'ORDER_PLACED':
      return {
        title: 'Заказ оформлен',
        body: `${order} успешно оформлен${totalSuffix(context.totalMinor)}. Ожидайте подтверждения.`,
      };
    case 'ORDER_CONFIRMED':
      return {
        title: 'Заказ подтверждён',
        body: `${order} подтверждён и скоро будет передан на кухню.`,
      };
    case 'PAYMENT_SUCCEEDED':
      return {
        title: 'Оплата прошла',
        body: `Оплата ${order.toLowerCase()}${totalSuffix(context.totalMinor)} прошла успешно.`,
      };
    case 'PAYMENT_FAILED':
      return {
        title: 'Оплата не прошла',
        body: `Не удалось оплатить ${order.toLowerCase()}. Повторите попытку или выберите другой способ оплаты.`,
      };
    case 'ORDER_COOKING':
      return {
        title: 'Заказ готовится',
        body: `${order} уже готовится на кухне.`,
      };
    case 'ORDER_READY':
      return {
        title: 'Заказ готов',
        body: `${order} готов. ${context.reason ?? 'Можно забирать или ожидать курьера.'}`,
      };
    case 'ORDER_DELIVERING':
      return {
        title: 'Заказ в пути',
        body: `Курьер уже везёт ${order.toLowerCase()}.`,
      };
    case 'ORDER_COMPLETED':
      return {
        title: 'Заказ завершён',
        body: `${order} завершён. Спасибо, что выбрали Anime Pizza!`,
      };
    case 'ORDER_CANCELLED':
      return {
        title: 'Заказ отменён',
        body: `${order} отменён${context.reason ? `: ${context.reason}` : '.'} Если это ошибка — свяжитесь с нами.`,
      };
  }
}

/** Стабильный ключ дедупликации для событий заказа. */
export function orderEventDedupeKey(orderId: string, eventType: OrderEventType): string {
  return `order:${orderId}:${eventType}`;
}
