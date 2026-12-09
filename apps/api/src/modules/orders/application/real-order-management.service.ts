import { DomainError } from '../../../common/domain-error.js';
import { OrderContext, type OrderActionInput, type OrderTransition } from '../domain/index.js';
import type {
  ActorContext,
  OrderManagementRepository,
  OrderManagementService,
} from './order-management.service.js';
import type { OrderContextSnapshot } from '../domain/index.js';
import type { OrderAction } from '../domain/index.js';

export class RealOrderManagementService implements OrderManagementService {
  constructor(protected readonly repository: OrderManagementRepository) {}

  async getOrder(_actor: ActorContext, orderId: string): Promise<OrderContextSnapshot> {
    const snapshot = await this.repository.getSnapshot(orderId);
    if (!snapshot) throw new DomainError('NOT_FOUND', 'Заказ не найден.');
    return snapshot;
  }

  async execute(
    actor: ActorContext,
    orderId: string,
    action: OrderAction,
    input: Omit<OrderActionInput, 'actor'>,
    expectedVersion: number,
  ): Promise<OrderTransition> {
    const snapshot = await this.getOrder(actor, orderId);
    if (snapshot.version !== expectedVersion) throw new DomainError('RESOURCE_CONFLICT');
    const context = OrderContext.restore(snapshot);
    const transition = context.execute(action, { ...input, actor: { id: actor.id, roles: [actor.role] } });
    const nextSnapshot: OrderContextSnapshot = {
      ...snapshot,
      status: context.status,
      paymentStatus: context.paymentStatus,
      version: context.version,
    };
    await this.repository.saveTransition(nextSnapshot, transition, expectedVersion, actor.role);
    return transition;
  }
}
