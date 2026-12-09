import type {
  DeliveryOutcome,
  NotificationChannelType,
  NotificationProvider,
  OutgoingNotification,
} from './domain/notification-provider.port.js';
import {
  orderEventDedupeKey,
  renderOrderNotification,
  type OrderEventType,
  type OrderNotificationContext,
} from './domain/order-notification.templates.js';

export class NotificationError extends Error {
  readonly code: 'PROVIDER_NOT_FOUND';

  constructor(code: 'PROVIDER_NOT_FOUND', message: string) {
    super(message);
    this.name = 'NotificationError';
    this.code = code;
  }
}

export interface OrderNotificationRequest {
  readonly orderId: string;
  readonly recipientId: string;
  readonly channels: readonly NotificationChannelType[];
  readonly eventType: OrderEventType;
  readonly context: OrderNotificationContext;
  /** Провайдер-специфичные дополнения по каналам (например, telegramChatId). */
  readonly dedupeKey?: string;
  readonly channelMetadata?: Partial<Record<NotificationChannelType, Record<string, string>>>;
}

/**
 * Сервис уведомлений. Зависит только от абстракции NotificationProvider:
 * состав провайдеров задаётся снаружи (массивом), поэтому замена или
 * добавление провайдера не требует изменений ни в этом сервисе,
 * ни в сервисах заказов.
 */
export class NotificationService {
  private readonly providersByChannel = new Map<NotificationChannelType, NotificationProvider>();

  constructor(providers: readonly NotificationProvider[]) {
    for (const provider of providers) {
      this.providersByChannel.set(provider.channel, provider);
    }
  }

  /** Прямая отправка по каналу, выбранному в уведомлении. */
  async send(notification: OutgoingNotification): Promise<DeliveryOutcome> {
    return this.resolveProvider(notification.channel).send(notification);
  }

  /** Уведомление по событию заказа во все запрошенные каналы. */
  notifyOrderEvent(request: OrderNotificationRequest): Promise<DeliveryOutcome[]> {
    const { title, body } = renderOrderNotification(request.eventType, request.context);
    return Promise.all(
      request.channels.map((channel) => {
        const metadata = request.channelMetadata?.[channel];
        return this.send({
          recipientId: request.recipientId,
          channel,
          title,
          body,
          orderId: request.orderId,
          dedupeKey: request.dedupeKey ?? orderEventDedupeKey(request.orderId, request.eventType),
          ...(metadata !== undefined ? { metadata } : {}),
        });
      }),
    );
  }

  registeredChannels(): readonly NotificationChannelType[] {
    return [...this.providersByChannel.keys()];
  }

  private resolveProvider(channel: NotificationChannelType): NotificationProvider {
    const provider = this.providersByChannel.get(channel);
    if (!provider) {
      throw new NotificationError(
        'PROVIDER_NOT_FOUND',
        `Провайдер для канала «${channel}» не зарегистрирован`,
      );
    }
    return provider;
  }
}
