// Публичный API модуля уведомлений (для последующего Nest DI).
export type {
  DeliveryOutcome,
  NotificationChannelType,
  NotificationDeliveryStatus,
  NotificationProvider,
  OutgoingNotification,
} from './domain/notification-provider.port.js';
export type {
  DeliveryAttemptRecord,
  DeliveryAttemptStatus,
  NewNotificationRecord,
  NotificationRepositoryPort,
  StoredNotification,
  StoredNotificationStatus,
} from './domain/notification-repository.port.js';
export {
  orderEventDedupeKey,
  renderOrderNotification,
  type OrderEventType,
  type OrderNotificationContext,
  type RenderedNotification,
} from './domain/order-notification.templates.js';
export {
  InAppNotificationProvider,
  NotificationValidationError,
} from './in-app-notification.provider.js';
export {
  NotificationError,
  NotificationService,
  type OrderNotificationRequest,
} from './notification.service.js';
