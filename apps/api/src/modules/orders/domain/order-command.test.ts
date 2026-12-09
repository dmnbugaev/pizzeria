import { describe, expect, it, vi } from 'vitest';
import {
  AssignCourier,
  CancelOrder,
  CompleteDelivery,
  ConfirmOrder,
  ConfirmPickup,
  InitiateRefund,
  MarkOrderReady,
  RecordQualityCheck,
  RejectOrder,
  StartCooking,
  OrderCommandDispatcher,
  type OrderCommand,
  type OrderCommandExecutionContext,
  type OrderCommandOutcome,
  type OrderCommandHandler,
} from './order-command.js';
import { OrderContext } from './order-context.js';
import type { FulfillmentType, OrderRole, OrderStatus, PaymentStatus } from './order-types.js';

function execution(role: OrderRole): OrderCommandExecutionContext {
  return {
    actor: { id: `${role.toLowerCase()}-1`, roles: [role] },
    expectedVersion: 4,
    idempotencyKey: 'command-key',
  };
}

function order(
  status: OrderStatus,
  fulfillmentType: FulfillmentType = 'DELIVERY',
  paymentStatus: PaymentStatus = 'PAID',
): OrderContext {
  return OrderContext.restore({
    orderId: 'order-1',
    status,
    fulfillmentType,
    paymentStatus,
    version: 4,
  });
}

interface CommandCase {
  readonly name: string;
  readonly command: OrderCommand;
  readonly status: OrderStatus;
  readonly role: OrderRole;
  readonly fulfillmentType: FulfillmentType;
  readonly expectedStatus: OrderStatus;
}

const commandCases: CommandCase[] = [
  {
    name: 'ConfirmOrder',
    command: new ConfirmOrder('order-1'),
    status: 'PENDING_CONFIRMATION',
    role: 'ADMIN',
    fulfillmentType: 'DELIVERY',
    expectedStatus: 'CONFIRMED',
  },
  {
    name: 'RejectOrder',
    command: new RejectOrder('order-1', 'not available'),
    status: 'PENDING_CONFIRMATION',
    role: 'ADMIN',
    fulfillmentType: 'DELIVERY',
    expectedStatus: 'REJECTED',
  },
  {
    name: 'CancelOrder',
    command: new CancelOrder('order-1', 'customer request'),
    status: 'CREATED',
    role: 'CUSTOMER',
    fulfillmentType: 'PICKUP',
    expectedStatus: 'CANCELLED',
  },
  {
    name: 'StartCooking',
    command: new StartCooking('order-1'),
    status: 'CONFIRMED',
    role: 'KITCHEN',
    fulfillmentType: 'DELIVERY',
    expectedStatus: 'COOKING',
  },
  {
    name: 'RecordQualityCheck failure',
    command: new RecordQualityCheck('order-1', false, 'undercooked'),
    status: 'QUALITY_CHECK',
    role: 'KITCHEN',
    fulfillmentType: 'DELIVERY',
    expectedStatus: 'COOKING',
  },
  {
    name: 'RecordQualityCheck pass',
    command: new RecordQualityCheck('order-1', true),
    status: 'QUALITY_CHECK',
    role: 'KITCHEN',
    fulfillmentType: 'DELIVERY',
    expectedStatus: 'PACKAGING',
  },
  {
    name: 'MarkOrderReady',
    command: new MarkOrderReady('order-1'),
    status: 'PACKAGING',
    role: 'KITCHEN',
    fulfillmentType: 'PICKUP',
    expectedStatus: 'READY',
  },
  {
    name: 'AssignCourier',
    command: new AssignCourier('order-1', 'courier-42'),
    status: 'READY',
    role: 'COURIER',
    fulfillmentType: 'DELIVERY',
    expectedStatus: 'DELIVERING',
  },
  {
    name: 'ConfirmPickup',
    command: new ConfirmPickup('order-1'),
    status: 'READY',
    role: 'CUSTOMER',
    fulfillmentType: 'PICKUP',
    expectedStatus: 'COMPLETED',
  },
  {
    name: 'CompleteDelivery',
    command: new CompleteDelivery('order-1'),
    status: 'DELIVERING',
    role: 'COURIER',
    fulfillmentType: 'DELIVERY',
    expectedStatus: 'COMPLETED',
  },
  {
    name: 'InitiateRefund',
    command: new InitiateRefund('order-1', 'customer complaint'),
    status: 'COMPLETED',
    role: 'ADMIN',
    fulfillmentType: 'DELIVERY',
    expectedStatus: 'COMPLETED',
  },
];

describe('Order commands', () => {
  it.each(commandCases)('$name delegates its action to OrderContext', (testCase) => {
    const context = order(testCase.status, testCase.fulfillmentType);

    const transition = testCase.command.execute(context, execution(testCase.role));

    expect(context.status).toBe(testCase.expectedStatus);
    expect(transition.action).toBe(testCase.command.action);
    expect(transition.version).toBe(5);
    if (testCase.command instanceof AssignCourier) {
      expect(transition.metadata).toEqual({ courierId: 'courier-42' });
    }
    if (testCase.command instanceof InitiateRefund) {
      expect(context.paymentStatus).toBe('REFUNDED');
    }
  });

  it('dispatcher calls the supplied handler with auth/concurrency context and returns a receipt', async () => {
    const domainOrder = order('PENDING_CONFIRMATION');
    const handle = vi.fn(
      async (
        command: OrderCommand,
        context: OrderCommandExecutionContext,
      ): Promise<OrderCommandOutcome> => ({
        transition: command.execute(domainOrder, context),
      }),
    );
    const handler: OrderCommandHandler = { handle };
    const dispatcher = new OrderCommandDispatcher(handler);
    const command = new ConfirmOrder('order-1');

    const receipt = await dispatcher.dispatch(command, {
      ...execution('ADMIN'),
      idempotencyKey: '  confirm-001  ',
      metadata: { source: 'test' },
    });

    expect(handle).toHaveBeenCalledOnce();
    expect(handle.mock.calls[0]?.[1]).toMatchObject({
      actor: { id: 'admin-1', roles: ['ADMIN'] },
      expectedVersion: 4,
      idempotencyKey: 'confirm-001',
    });
    expect(receipt).toEqual({
      commandType: 'CONFIRM_ORDER',
      orderId: 'order-1',
      action: 'CONFIRM',
      from: 'PENDING_CONFIRMATION',
      to: 'CONFIRMED',
      actorId: 'admin-1',
      expectedVersion: 4,
      orderVersion: 5,
      idempotencyKey: 'confirm-001',
      bpmnEventId: 'order.confirmed',
      metadata: { source: 'test' },
    });
  });

  it('rejects invalid idempotency/concurrency envelopes before handler execution', async () => {
    const handler: OrderCommandHandler = { handle: vi.fn() };
    const dispatcher = new OrderCommandDispatcher(handler);

    await expect(
      dispatcher.dispatch(new ConfirmOrder('order-1'), {
        ...execution('ADMIN'),
        expectedVersion: -1,
      }),
    ).rejects.toThrow(/expectedVersion/);
    await expect(
      dispatcher.dispatch(new ConfirmOrder('order-1'), {
        ...execution('ADMIN'),
        idempotencyKey: '   ',
      }),
    ).rejects.toThrow(/idempotencyKey/);
    expect(handler.handle).not.toHaveBeenCalled();
  });
});
