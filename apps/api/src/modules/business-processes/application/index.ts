// Публичный API прикладного слоя бизнес-процессов (для последующего Nest DI).
export {
  DomainEventCollector,
  type DomainEventBase,
  type OrderDomainEvent,
  type OrderPlacedEvent,
  type OrderStatusChangedEvent,
  type PaymentCompletedEvent,
  type PaymentFailedEvent,
} from './events/domain-event.js';
export {
  CriticalObserverError,
  DomainEventDispatcher,
  type DomainEventObserver,
  type EventDispatcherOptions,
  type ObserverHandleResult,
  type ObserverHandleStatus,
} from './events/event-dispatcher.js';
export type {
  AnalyticsPort,
  AnalyticsTrackCommand,
  InboxPort,
  KitchenQueueItem,
  KitchenQueuePort,
  OrderHistoryEntry,
  OrderHistoryPort,
} from './events/observer-ports.js';
export { NotificationObserver } from './observers/notification.observer.js';
export { AnalyticsObserver } from './observers/analytics.observer.js';
export { OrderHistoryObserver } from './observers/order-history.observer.js';
export { KitchenQueueObserver } from './observers/kitchen-queue.observer.js';
export {
  ProcessExecutionRecorder,
  ProcessRecordingError,
  type ProcessExecutionPort,
  type ProcessStepRecord,
} from './process-execution-recorder.js';
