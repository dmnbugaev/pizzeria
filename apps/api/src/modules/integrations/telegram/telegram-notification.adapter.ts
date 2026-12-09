import type {
  DeliveryOutcome,
  NotificationProvider,
  OutgoingNotification,
} from '../../notifications/domain/notification-provider.port.js';
import type { TelegramModule } from './telegram.module.js';
import type { TelegramErrorCode } from './telegram.types.js';

/** Порт разрешения доменного userId в Telegram chat_id. */
export interface TelegramChatIdResolver {
  resolveChatId(userId: string): Promise<string | null>;
}

/** Экранирование для Telegram parse_mode=HTML. */
export function escapeTelegramHtml(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

const ERROR_MESSAGES_RU: Readonly<Record<TelegramErrorCode, string>> = {
  CHAT_NOT_FOUND: 'Telegram-чат не найден. Проверьте привязку аккаунта.',
  BOT_BLOCKED: 'Пользователь заблокировал бота. Уведомление не доставлено.',
  MESSAGE_TOO_LONG: 'Текст уведомления слишком длинный для Telegram.',
  RATE_LIMITED: 'Превышен лимит отправки Telegram. Повторите позже.',
  INVALID_CHAT_ID: 'Некорректный идентификатор Telegram-чата.',
  NETWORK_ERROR: 'Сетевой сбой при обращении к Telegram.',
  UNAUTHORIZED: 'Telegram отклонил запрос: проверьте конфигурацию бота.',
  UNKNOWN: 'Не удалось доставить уведомление в Telegram.',
};

/**
 * Адаптер (паттерн «Адаптер») между доменным NotificationProvider
 * и независимым TelegramModule. Нормализует:
 *  - получателя: userId/metadata.telegramChatId → chat_id;
 *  - тело: title + body → HTML-текст с parse_mode=HTML;
 *  - результат: ok/message_id/error → DeliveryOutcome;
 *  - ошибки: коды Telegram → доменные коды и русские сообщения.
 *
 * TelegramModule при этом остаётся независимым от домена.
 */
export class TelegramNotificationAdapter implements NotificationProvider {
  readonly channel = 'TELEGRAM' as const;

  constructor(
    private readonly telegram: TelegramModule,
    private readonly chatIdResolver?: TelegramChatIdResolver,
  ) {}

  async send(notification: OutgoingNotification): Promise<DeliveryOutcome> {
    const chatId = await this.resolveChatId(notification);
    if (chatId === null) {
      return {
        status: 'FAILED',
        attemptNo: 1,
        errorCode: 'CHAT_NOT_LINKED',
        errorMessage:
          'Telegram не привязан к аккаунту. Привяжите Telegram в личном кабинете.',
      };
    }

    const result = await this.telegram.sendMessage({
      chatId,
      text: this.formatBody(notification),
      parseMode: 'HTML',
    });

    if (result.ok) {
      return {
        status: 'SENT',
        attemptNo: 1,
        ...(result.messageId !== undefined
          ? { providerMessageId: String(result.messageId) }
          : {}),
      };
    }

    const error = result.error ?? { code: 'UNKNOWN' as const, description: 'unknown' };
    return {
      status: 'FAILED',
      attemptNo: 1,
      errorCode: error.code,
      errorMessage: ERROR_MESSAGES_RU[error.code] ?? ERROR_MESSAGES_RU.UNKNOWN,
    };
  }

  /** title полужирным, далее тело — в формате HTML для parse_mode=HTML. */
  private formatBody(notification: OutgoingNotification): string {
    return `<b>${escapeTelegramHtml(notification.title)}</b>\n${escapeTelegramHtml(notification.body)}`;
  }

  private async resolveChatId(notification: OutgoingNotification): Promise<string | null> {
    const fromMetadata = notification.metadata?.['telegramChatId'];
    if (fromMetadata !== undefined && fromMetadata.trim()) {
      return fromMetadata;
    }
    if (this.chatIdResolver) {
      return this.chatIdResolver.resolveChatId(notification.recipientId);
    }
    return null;
  }
}
