import type { Role } from '@anime-pizza/contracts';
import type {
  OrderAction,
  OrderActionInput,
  OrderContextSnapshot,
  OrderTransition,
} from '../domain/index.js';

export interface ActorContext {
  readonly id: string;
  readonly role: Role;
}

export interface OrderAccessView {
  readonly snapshot: OrderContextSnapshot;
  readonly customerId: string;
  readonly assignedCourierId: string | null;
}

export interface OrderManagementRepository {
  findAccessView(orderId: string): Promise<OrderAccessView | null>;
  getSnapshot(orderId: string): Promise<OrderContextSnapshot | null>;
  saveTransition(
    snapshot: OrderContextSnapshot,
    transition: OrderTransition,
    expectedVersion: number,
    actorRole?: Role,
  ): Promise<void>;
}

export interface OrderManagementService {
  getOrder(actor: ActorContext, orderId: string): Promise<OrderContextSnapshot>;
  execute(
    actor: ActorContext,
    orderId: string,
    action: OrderAction,
    input: Omit<OrderActionInput, 'actor'>,
    expectedVersion: number,
  ): Promise<OrderTransition>;
}
