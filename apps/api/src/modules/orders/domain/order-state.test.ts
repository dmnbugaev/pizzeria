import { describe, expect, it } from 'vitest';
import { OrderContext } from './order-context.js';
import { restoreOrderState } from './order-state.js';
import {
  ORDER_ACTION_DEFINITIONS,
  ORDER_STATUSES,
  OrderDomainError,
  type FulfillmentType,
  type OrderAction,
  type OrderActionInput,
  type OrderRole,
  type OrderStatus,
  type PaymentStatus,
} from './order-types.js';

const transitions: readonly [OrderStatus, OrderAction, OrderStatus][] = [
  ['CREATED', 'REQUEST_PAYMENT', 'PENDING_PAYMENT'],
  ['CREATED', 'SUBMIT_FOR_CONFIRMATION', 'PENDING_CONFIRMATION'],
  ['CREATED', 'CANCEL', 'CANCELLED'],
  ['PENDING_PAYMENT', 'PAYMENT_SUCCEEDED', 'PENDING_CONFIRMATION'],
  ['PENDING_PAYMENT', 'PAYMENT_FAILED', 'PAYMENT_FAILED'],
  ['PENDING_PAYMENT', 'CANCEL', 'CANCELLED'],
  ['PAYMENT_FAILED', 'RETRY_PAYMENT', 'PENDING_PAYMENT'],
  ['PAYMENT_FAILED', 'CANCEL', 'CANCELLED'],
  ['PENDING_CONFIRMATION', 'CONFIRM', 'CONFIRMED'],
  ['PENDING_CONFIRMATION', 'REJECT', 'REJECTED'],
  ['PENDING_CONFIRMATION', 'CANCEL', 'CANCELLED'],
  ['CONFIRMED', 'START_COOKING', 'COOKING'],
  ['CONFIRMED', 'RAISE_ISSUE', 'REQUIRES_RESOLUTION'],
  ['CONFIRMED', 'CANCEL', 'CANCELLED'],
  ['COOKING', 'COMPLETE_COOKING', 'QUALITY_CHECK'],
  ['COOKING', 'RAISE_ISSUE', 'REQUIRES_RESOLUTION'],
  ['COOKING', 'CANCEL', 'CANCELLED'],
  ['QUALITY_CHECK', 'QUALITY_FAILED', 'COOKING'],
  ['QUALITY_CHECK', 'QUALITY_PASSED', 'PACKAGING'],
  ['QUALITY_CHECK', 'RAISE_ISSUE', 'REQUIRES_RESOLUTION'],
  ['QUALITY_CHECK', 'CANCEL', 'CANCELLED'],
  ['REQUIRES_RESOLUTION', 'RESOLVE_ISSUE', 'CONFIRMED'],
  ['REQUIRES_RESOLUTION', 'CANCEL', 'CANCELLED'],
  ['PACKAGING', 'MARK_READY', 'READY'],
  ['PACKAGING', 'RAISE_ISSUE', 'REQUIRES_RESOLUTION'],
  ['PACKAGING', 'CANCEL', 'CANCELLED'],
  ['READY', 'ASSIGN_COURIER', 'DELIVERING'],
  ['READY', 'CONFIRM_PICKUP', 'COMPLETED'],
  ['READY', 'CANCEL', 'CANCELLED'],
  ['DELIVERING', 'COMPLETE_DELIVERY', 'COMPLETED'],
  ['DELIVERING', 'CANCEL', 'CANCELLED'],
];

const actions = Object.keys(ORDER_ACTION_DEFINITIONS) as OrderAction[];

function input(action: OrderAction, role?: OrderRole): OrderActionInput {
  const definition = ORDER_ACTION_DEFINITIONS[action];
  const defaultRole = definition.allowedRoles[0];
  if (defaultRole === undefined) {
    throw new Error(`No test role for ${action}`);
  }
  return {
    actor: { id: 'actor-1', roles: [role ?? defaultRole] },
    ...(definition.requiresReason ? { reason: 'test reason' } : {}),
    metadata: { correlationId: 'test-correlation' },
  };
}

function restored(
  status: OrderStatus,
  options: { paymentStatus?: PaymentStatus; fulfillmentType?: FulfillmentType } = {},
): OrderContext {
  return OrderContext.restore({
    orderId: `order-${status}`,
    status,
    paymentStatus: options.paymentStatus ?? 'PAID',
    fulfillmentType:
      options.fulfillmentType ??
      (status === 'READY' || status === 'DELIVERING' ? 'DELIVERY' : 'PICKUP'),
    version: 4,
  });
}

describe('Order state machine', () => {
  it.each(transitions)('allows %s -- %s --> %s', (from, action, to) => {
    const order = restored(from, {
      fulfillmentType: action === 'CONFIRM_PICKUP' ? 'PICKUP' : 'DELIVERY',
    });

    const result = order.execute(action, input(action));

    expect(order.status).toBe(to);
    expect(result).toMatchObject({
      from,
      to,
      action,
      version: 5,
      bpmnEventId: ORDER_ACTION_DEFINITIONS[action].bpmnEventId,
    });
  });

  it.each(ORDER_STATUSES)('rejects every action outside the matrix for %s', (status) => {
    for (const action of actions) {
      const allowed = transitions.some(
        ([from, candidate]) => from === status && candidate === action,
      );
      const completedRefund = status === 'COMPLETED' && action === 'INITIATE_REFUND';
      if (allowed || completedRefund) {
        continue;
      }
      const order = restored(status);
      expect(() => order.execute(action, input(action)), `${status} must reject ${action}`).toThrow(
        /not allowed/,
      );
    }
  });

  it('supports the quality failure loop and subsequent quality pass', () => {
    const order = restored('QUALITY_CHECK');

    order.execute('QUALITY_FAILED', input('QUALITY_FAILED'));
    expect(order.status).toBe('COOKING');
    order.execute('COMPLETE_COOKING', input('COMPLETE_COOKING'));
    expect(order.status).toBe('QUALITY_CHECK');
    order.execute('QUALITY_PASSED', input('QUALITY_PASSED'));
    expect(order.status).toBe('PACKAGING');
  });

  it('enforces delivery and pickup fulfillment preconditions', () => {
    const pickup = restored('READY', { fulfillmentType: 'PICKUP' });
    expect(() => pickup.execute('ASSIGN_COURIER', input('ASSIGN_COURIER'))).toThrow(
      /requires DELIVERY/,
    );

    const delivery = restored('READY', { fulfillmentType: 'DELIVERY' });
    expect(() => delivery.execute('CONFIRM_PICKUP', input('CONFIRM_PICKUP'))).toThrow(
      /requires PICKUP/,
    );

    delivery.execute('ASSIGN_COURIER', input('ASSIGN_COURIER'));
    expect(delivery.status).toBe('DELIVERING');
  });

  it('rejects unpaid pickup and delivery completion', () => {
    const pickup = restored('READY', { fulfillmentType: 'PICKUP', paymentStatus: 'UNPAID' });
    const delivery = restored('DELIVERING', { paymentStatus: 'UNPAID' });

    expect(() => pickup.execute('CONFIRM_PICKUP', input('CONFIRM_PICKUP'))).toThrow(/PAID/);
    expect(() => delivery.execute('COMPLETE_DELIVERY', input('COMPLETE_DELIVERY'))).toThrow(/PAID/);
    expect(pickup.status).toBe('READY');
    expect(delivery.status).toBe('DELIVERING');
  });

  it('restores all fourteen concrete states and rejects unknown persisted ids', () => {
    expect(ORDER_STATUSES).toHaveLength(14);
    for (const status of ORDER_STATUSES) {
      const state = restoreOrderState(status);
      expect(state.status).toBe(status);
      expect(restored(status).state.constructor).toBe(state.constructor);
    }
    expect(() => restoreOrderState('NOT_A_STATE')).toThrowError(OrderDomainError);
    expect(() => restoreOrderState('NOT_A_STATE')).toThrow(/Unknown order state/);
  });

  it('enforces action roles, mandatory reasons and emits BPMN/action metadata', () => {
    const order = restored('PENDING_CONFIRMATION');
    expect(() => order.execute('CONFIRM', input('CONFIRM', 'CUSTOMER'))).toThrow(/not authorized/);
    expect(() => order.execute('REJECT', input('REJECT', 'ADMIN'))).not.toThrow();

    const rejectionOrder = restored('PENDING_CONFIRMATION');
    expect(() =>
      rejectionOrder.execute('REJECT', {
        actor: { id: 'admin', roles: ['ADMIN'] },
        reason: '   ',
      }),
    ).toThrow(/requires a reason/);

    const confirmed = restored('PENDING_CONFIRMATION');
    const transition = confirmed.execute('CONFIRM', input('CONFIRM'));
    expect(transition.bpmnEventId).toBe('order.confirmed');
    expect(transition.metadata).toEqual({ correlationId: 'test-correlation' });
  });

  it('updates payment state on payment actions and keeps terminal states closed', () => {
    const order = OrderContext.create('order-payment', 'DELIVERY');
    order.execute('REQUEST_PAYMENT', input('REQUEST_PAYMENT'));
    expect(order.paymentStatus).toBe('PENDING');
    order.execute('PAYMENT_SUCCEEDED', input('PAYMENT_SUCCEEDED'));
    expect(order.paymentStatus).toBe('PAID');

    for (const status of ['REJECTED', 'CANCELLED'] as const) {
      const terminal = restored(status);
      expect(() => terminal.execute('CANCEL', input('CANCEL'))).toThrow(/not allowed/);
    }
    const completed = restored('COMPLETED');
    expect(() => completed.execute('START_COOKING', input('START_COOKING'))).toThrow(/not allowed/);
  });
});
