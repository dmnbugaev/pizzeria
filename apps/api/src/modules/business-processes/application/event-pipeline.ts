import type { NotificationService } from '../../notifications/notification.service.js';
import type { NotificationRepositoryPort } from '../../notifications/domain/notification-repository.port.js';
import { DomainEventDispatcher, type EventDispatcherOptions } from './events/event-dispatcher.js';
import type {
  AnalyticsPort,
  InboxPort,
  KitchenQueuePort,
  OrderHistoryPort,
} from './events/observer-ports.js';
import { NotificationObserver } from './observers/notification.observer.js';
import { AnalyticsObserver } from './observers/analytics.observer.js';
import { OrderHistoryObserver } from './observers/order-history.observer.js';
import { KitchenQueueObserver } from './observers/kitchen-queue.observer.js';

export interface DomainEventPipelineDeps {
  readonly inbox: InboxPort;
  readonly notifications: NotificationService;
  readonly notificationRepository?: NotificationRepositoryPort;
  readonly analytics: AnalyticsPort;
  readonly orderHistory: OrderHistoryPort;
  readonly kitchenQueue: KitchenQueuePort;
}

/**
 * Сборка production-конвейера доменных событий: все четыре наблюдателя
 * за абстракциями портов. Замена любого адаптера (БД, аналитика, очередь)
 * не требует изменения конвейера.
 */
export function createDomainEventPipeline(
  deps: DomainEventPipelineDeps,
  options?: EventDispatcherOptions,
): DomainEventDispatcher {
  return new DomainEventDispatcher(
    [
      new NotificationObserver(deps.notifications, deps.notificationRepository),
      new AnalyticsObserver(deps.analytics),
      new OrderHistoryObserver(deps.orderHistory),
      new KitchenQueueObserver(deps.kitchenQueue),
    ],
    deps.inbox,
    options,
  );
}
