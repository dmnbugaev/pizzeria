/**
 * Доменный контракт уведомлений Anime Pizza.
 * Каналы и тексты — доменные; провайдер-специфика скрыта за NotificationProvider.
 */

export type NotificationChannelType = 'IN_APP' | 'EMAIL' | 'SMS' | 'PUSH' | 'TELEGRAM';

export interface OutgoingNotification {
  /** Доменный идентификатор получателя (userId). */
  readonly recipientId: string;
  readonly channel: NotificationChannelType;
  readonly title: string;
  readonly body: string;
  readonly orderId?: string | undefined;
  /**
   * Ключ дедупликации: повторная отправка с тем же ключом для того же
   * получателя не создаёт дубликат уведомления.
   */
  readonly dedupeKey: string;
  /** Провайдер-специфичные дополнения (например, telegramChatId). */
  readonly metadata?: Readonly<Record<string, string>> | undefined;
}

export type NotificationDeliveryStatus = 'SENT' | 'FAILED';

export interface DeliveryOutcome {
  readonly status: NotificationDeliveryStatus;
  /** Идентификатор сообщения у провайдера (или id записи для in-app). */
  readonly providerMessageId?: string;
  /** Номер попытки доставки (0 — дедуплицировано, повторной отправки не было). */
  readonly attemptNo: number;
  readonly errorCode?: string;
  readonly errorMessage?: string;
  /** true — уведомление уже существовало, повторная доставка не выполнялась. */
  readonly deduplicated?: boolean;
}

/**
 * Порт провайдера уведомлений. Бизнес-ошибки доставки возвращаются
 * как DeliveryOutcome со статусом FAILED (не исключением); исключения —
 * только для невалидного входа и инфраструктурных сбоев.
 */
export interface NotificationProvider {
  readonly channel: NotificationChannelType;
  send(notification: OutgoingNotification): Promise<DeliveryOutcome>;
}
