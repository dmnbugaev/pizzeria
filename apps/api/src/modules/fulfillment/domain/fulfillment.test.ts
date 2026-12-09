import { describe, expect, it, vi } from 'vitest';
import { DeliveryOrderFactory, PickupOrderFactory } from './fulfillment.factory.js';
import type { FulfillmentContext } from './fulfillment.types.js';

const estimator = { strategyKey: 'test-estimator', estimateMinutes: () => 5 };
const completion = { markCompleted: vi.fn(async () => {}), notifyCustomer: vi.fn(async () => {}) };
const pickup: FulfillmentContext = {
  orderId: 'order-1', fulfillmentMethod: 'PICKUP', orderStatus: 'READY', paymentStatus: 'PAID',
  expectedVersion: 3, actorId: 'admin-1',
};

describe('fulfillment abstract factory and template method', () => {
  it('executes resumable pickup stages through inherited workflow', async () => {
    const process = new PickupOrderFactory(estimator).createProcess(completion);
    expect((await process.advance('VALIDATE', pickup)).nextPhase).toBe('PAYMENT');
    expect((await process.advance('PAYMENT', pickup)).nextPhase).toBe('HANDOFF');
    expect((await process.advance('HANDOFF', pickup)).nextPhase).toBe('COMPLETE');
    expect((await process.advance('COMPLETE', pickup)).nextPhase).toBe('FINISHED');
    expect(completion.markCompleted).toHaveBeenCalledWith(pickup);
    expect(completion.notifyCustomer).toHaveBeenCalledWith(pickup);
  });

  it('rejects mixed factory families and unpaid completion', async () => {
    const delivery = new DeliveryOrderFactory(estimator).createProcess(completion);
    await expect(delivery.advance('VALIDATE', pickup)).rejects.toMatchObject({ code: 'INVALID_ORDER_TRANSITION' });
    const process = new PickupOrderFactory(estimator).createProcess(completion);
    await expect(process.advance('PAYMENT', { ...pickup, paymentStatus: 'DEFERRED' })).rejects.toMatchObject({ code: 'PAYMENT_FAILED' });
  });
});
