import { describe, expect, it } from 'vitest';
import { OrderManagementProxy } from './order-management.proxy.js';
import { RealOrderManagementService } from './real-order-management.service.js';
import type { OrderManagementRepository } from './order-management.service.js';

const snapshot = {
  orderId: 'order-1', status: 'READY' as const, paymentStatus: 'PAID' as const,
  fulfillmentType: 'DELIVERY' as const, version: 1,
};
const repository: OrderManagementRepository = {
  findAccessView: async () => ({ snapshot, customerId: 'customer-1', assignedCourierId: 'courier-1' }),
  getSnapshot: async () => snapshot,
  saveTransition: async () => {},
};

describe('OrderManagementProxy', () => {
  it('allows assigned courier and rejects another courier', async () => {
    const service = new OrderManagementProxy(new RealOrderManagementService(repository), repository);
    await expect(service.getOrder({ id: 'courier-1', role: 'COURIER' }, 'order-1')).resolves.toEqual(snapshot);
    await expect(service.getOrder({ id: 'courier-2', role: 'COURIER' }, 'order-1')).rejects.toMatchObject({ code: 'ACCESS_DENIED' });
  });

  it('enforces ownership and operation permissions', async () => {
    const service = new OrderManagementProxy(new RealOrderManagementService(repository), repository);
    await expect(service.getOrder({ id: 'customer-2', role: 'CUSTOMER' }, 'order-1')).rejects.toMatchObject({ code: 'ACCESS_DENIED' });
    await expect(service.execute({ id: 'customer-1', role: 'CUSTOMER' }, 'order-1', 'CONFIRM', {}, 1)).rejects.toMatchObject({ code: 'ACCESS_DENIED' });
  });
});
