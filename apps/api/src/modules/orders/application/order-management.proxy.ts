import { DomainError } from '../../../common/domain-error.js';
import type { OrderAction, OrderActionInput, OrderContextSnapshot, OrderTransition } from '../domain/index.js';
import type { ActorContext, OrderManagementRepository, OrderManagementService } from './order-management.service.js';

const customerActions = new Set<OrderAction>([
  'REQUEST_PAYMENT', 'SUBMIT_FOR_CONFIRMATION', 'RETRY_PAYMENT', 'CANCEL', 'CONFIRM_PICKUP',
]);
const kitchenActions = new Set<OrderAction>([
  'START_COOKING', 'COMPLETE_COOKING', 'QUALITY_PASSED', 'QUALITY_FAILED', 'RAISE_ISSUE', 'MARK_READY',
]);

export class OrderManagementProxy implements OrderManagementService {
  constructor(
    private readonly real: OrderManagementService,
    private readonly repository: OrderManagementRepository,
  ) {}

  async getOrder(actor: ActorContext, orderId: string): Promise<OrderContextSnapshot> {
    await this.authorize(actor, orderId);
    return this.real.getOrder(actor, orderId);
  }

  async execute(
    actor: ActorContext,
    orderId: string,
    action: OrderAction,
    input: Omit<OrderActionInput, 'actor'>,
    expectedVersion: number,
  ): Promise<OrderTransition> {
    await this.authorize(actor, orderId, action);
    return this.real.execute(actor, orderId, action, input, expectedVersion);
  }

  private async authorize(actor: ActorContext, orderId: string, action?: OrderAction): Promise<void> {
    if (actor.role === 'ADMIN') return;
    const order = await this.repository.findAccessView(orderId);
    if (!order) throw new DomainError('NOT_FOUND', 'Заказ не найден.');
    if (actor.role === 'CUSTOMER') {
      if (order.customerId !== actor.id || (action && !customerActions.has(action))) {
        throw new DomainError('ACCESS_DENIED');
      }
      return;
    }
    if (actor.role === 'KITCHEN') {
      if (action && !kitchenActions.has(action)) throw new DomainError('ACCESS_DENIED');
      return;
    }
    if (actor.role === 'COURIER') {
      if (order.assignedCourierId !== actor.id || (action && action !== 'COMPLETE_DELIVERY')) {
        throw new DomainError('ACCESS_DENIED');
      }
      return;
    }
    throw new DomainError('ACCESS_DENIED');
  }
}
