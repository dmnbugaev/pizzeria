import { describe, expect, it } from 'vitest';
import {
  effectivePaymentStatus,
  getAdminOrderActions,
  type AdminOrderRow,
} from '~/pages/admin.vue';

function makeOrder(overrides: Partial<AdminOrderRow>): AdminOrderRow {
  return {
    id: 'order-1',
    number: 'AP-1001',
    status: 'CREATED',
    version: 3,
    fulfillmentMethod: 'DELIVERY',
    paymentMethod: 'ONLINE',
    paymentStatus: 'PENDING',
    payment: { status: 'PENDING' },
    total: { amountMinor: 129000, currency: 'RUB' },
    itemsCount: 2,
    createdAt: '2026-12-09T10:00:00.000Z',
    customerName: 'Аки',
    address: null,
    ...overrides,
  };
}

function kinds(order: AdminOrderRow): string[] {
  return getAdminOrderActions(order).map((action) => action.kind);
}

describe('effectivePaymentStatus', () => {
  it('предпочитает сырой payment.status производному полю', () => {
    expect(effectivePaymentStatus(makeOrder({ paymentStatus: 'PENDING', payment: { status: 'PAID' } }))).toBe('PAID');
  });

  it('использует paymentStatus, если payment отсутствует', () => {
    expect(effectivePaymentStatus(makeOrder({ payment: null, paymentStatus: 'PAID' }))).toBe('PAID');
  });
});

describe('getAdminOrderActions', () => {
  it('PENDING_CONFIRMATION: подтверждение и отклонение', () => {
    expect(kinds(makeOrder({ status: 'PENDING_CONFIRMATION' }))).toEqual(['confirm', 'reject']);
  });

  it('REQUIRES_RESOLUTION: решение проблемы', () => {
    expect(kinds(makeOrder({ status: 'REQUIRES_RESOLUTION' }))).toEqual(['resolve']);
  });

  it('READY + DELIVERY: назначение курьера независимо от оплаты', () => {
    expect(kinds(makeOrder({ status: 'READY', fulfillmentMethod: 'DELIVERY' }))).toEqual(['assign-courier']);
  });

  it('READY + PICKUP + PAID: подтверждение выдачи', () => {
    expect(
      kinds(makeOrder({ status: 'READY', fulfillmentMethod: 'PICKUP', payment: { status: 'PAID' } })),
    ).toEqual(['confirm-pickup']);
  });

  it('READY + PICKUP + ON_RECEIPT + DEFERRED/FAILED: приём оплаты', () => {
    const deferred = makeOrder({
      status: 'READY',
      fulfillmentMethod: 'PICKUP',
      paymentMethod: 'ON_RECEIPT',
      payment: { status: 'DEFERRED' },
    });
    const failed = makeOrder({
      status: 'READY',
      fulfillmentMethod: 'PICKUP',
      paymentMethod: 'ON_RECEIPT',
      payment: { status: 'FAILED' },
    });
    expect(kinds(deferred)).toEqual(['collect-payment']);
    expect(kinds(failed)).toEqual(['collect-payment']);
    // После приёма оплаты (PAID) появляется «Подтвердить выдачу» — см. тест выше.
    const labels = getAdminOrderActions(deferred).map((action) => action.label);
    expect(labels).toEqual(['Подтвердить получение оплаты']);
  });

  it('READY + PICKUP + ONLINE + DEFERRED: действий нет (приём только при оплате при получении)', () => {
    expect(
      kinds(makeOrder({ status: 'READY', fulfillmentMethod: 'PICKUP', paymentMethod: 'ONLINE', payment: { status: 'DEFERRED' } })),
    ).toEqual([]);
  });

  it('READY + DELIVERY + ON_RECEIPT + DEFERRED: только назначение курьера', () => {
    expect(
      kinds(
        makeOrder({ status: 'READY', fulfillmentMethod: 'DELIVERY', paymentMethod: 'ON_RECEIPT', payment: { status: 'DEFERRED' } }),
      ),
    ).toEqual(['assign-courier']);
  });

  it('READY + PICKUP без оплаты: действий нет', () => {
    expect(kinds(makeOrder({ status: 'READY', fulfillmentMethod: 'PICKUP' }))).toEqual([]);
    expect(
      kinds(makeOrder({ status: 'READY', fulfillmentMethod: 'PICKUP', payment: { status: 'PROCESSING' } })),
    ).toEqual([]);
  });

  it('CANCELLED/REJECTED с REFUND_PENDING/REFUND_FAILED: возврат', () => {
    expect(kinds(makeOrder({ status: 'CANCELLED', payment: { status: 'REFUND_PENDING' } }))).toEqual(['refund']);
    expect(kinds(makeOrder({ status: 'REJECTED', payment: { status: 'REFUND_FAILED' } }))).toEqual(['refund']);
  });

  it('CANCELLED без ожидающего возврата: действий нет', () => {
    expect(kinds(makeOrder({ status: 'CANCELLED', payment: { status: 'PAID' } }))).toEqual([]);
    expect(kinds(makeOrder({ status: 'CANCELLED', payment: { status: 'REFUNDED' } }))).toEqual([]);
  });

  it('прочие статусы (COOKING, COMPLETED, CREATED…): действий нет', () => {
    expect(kinds(makeOrder({ status: 'COOKING' }))).toEqual([]);
    expect(kinds(makeOrder({ status: 'COMPLETED' }))).toEqual([]);
    expect(kinds(makeOrder({ status: 'CREATED' }))).toEqual([]);
  });
});
