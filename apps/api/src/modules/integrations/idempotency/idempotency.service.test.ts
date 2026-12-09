import { describe, expect, it } from 'vitest';
import { IdempotencyService } from './idempotency.service.js';
import { InMemoryIdempotencyStore } from './in-memory-idempotency.store.js';
import { canonicalJson, fingerprintOf } from './idempotency.port.js';
import { DemoPaymentProvider } from '../demo-payments/demo-payment-provider.js';
import { DemoPaymentGatewayAdapter } from '../demo-payments/demo-payment-gateway.adapter.js';
import { PaymentError } from '../../payments/domain/payment.errors.js';
import type { CreatePaymentRequest } from '../../payments/domain/payment-gateway.port.js';

describe('fingerprint', () => {
  it('канонический JSON не зависит от порядка ключей', () => {
    expect(canonicalJson({ b: 1, a: { d: [1, 2], c: 'x' } })).toBe(
      canonicalJson({ a: { c: 'x', d: [1, 2] }, b: 1 }),
    );
  });

  it('одинаковое содержимое → одинаковый отпечаток, разное → разный', () => {
    const a = fingerprintOf({ amountMinor: 100, orderId: 'o-1' });
    const b = fingerprintOf({ orderId: 'o-1', amountMinor: 100 });
    const c = fingerprintOf({ amountMinor: 101, orderId: 'o-1' });
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });
});

describe('IdempotencyService', () => {
  it('same key + same hash → прежний результат без повторного выполнения', async () => {
    const service = new IdempotencyService(new InMemoryIdempotencyStore());
    let calls = 0;
    const operation = () => {
      calls += 1;
      return Promise.resolve({ ref: 'ref-1' });
    };
    const payload = { amountMinor: 100, orderId: 'o-1' };

    const first = await service.execute('payments', 'key-1', payload, operation);
    const second = await service.execute('payments', 'key-1', payload, operation);

    expect(first).toEqual({ result: { ref: 'ref-1' }, replayed: false });
    expect(second).toEqual({ result: { ref: 'ref-1' }, replayed: true });
    expect(calls).toBe(1);
  });

  it('same key + different hash → конфликт идемпотентности', async () => {
    const service = new IdempotencyService(new InMemoryIdempotencyStore());
    await service.execute('payments', 'key-2', { amount: 100 }, () =>
      Promise.resolve('ok'),
    );

    const error = await service
      .execute('payments', 'key-2', { amount: 200 }, () => Promise.resolve('ok'))
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(PaymentError);
    expect((error as PaymentError).code).toBe('IDEMPOTENCY_CONFLICT');
  });

  it('одинаковый payload в разных scope не конфликтует', async () => {
    const service = new IdempotencyService(new InMemoryIdempotencyStore());
    const payload = { amount: 100 };

    const a = await service.execute('payments', 'key-3', payload, () => Promise.resolve(1));
    const b = await service.execute('refunds', 'key-3', payload, () => Promise.resolve(2));

    expect(a.result).toBe(1);
    expect(b.result).toBe(2);
  });

  it('ошибка операции освобождает ключ: повтор разрешён и не считается дубликатом', async () => {
    const service = new IdempotencyService(new InMemoryIdempotencyStore());
    let calls = 0;

    await expect(
      service.execute('payments', 'key-4', { amount: 100 }, () => {
        calls += 1;
        return Promise.reject(new Error('временный сбой'));
      }),
    ).rejects.toThrow('временный сбой');

    const retry = await service.execute('payments', 'key-4', { amount: 100 }, () => {
      calls += 1;
      return Promise.resolve('recovered');
    });

    expect(retry).toEqual({ result: 'recovered', replayed: false });
    expect(calls).toBe(2);
  });

  it('предотвращает дублирование финансового эффекта: шлюз вызывается один раз', async () => {
    const provider = new DemoPaymentProvider();
    const gateway = new DemoPaymentGatewayAdapter(provider);
    const service = new IdempotencyService(new InMemoryIdempotencyStore());

    const paymentRequest: CreatePaymentRequest = {
      paymentId: '7c9e6679-7425-40de-944b-e07fc1f90ae7',
      orderId: '9b2f1b3c-1111-4a2b-9c3d-1234567890ab',
      amountMinor: 250_000,
      currency: 'RUB',
      description: 'Заказ №A-200',
      idempotencyKey: 'inner-idem-key',
    };

    let gatewayCalls = 0;
    const charge = () => {
      gatewayCalls += 1;
      return gateway.createPayment(paymentRequest);
    };

    const first = await service.execute('payments.create', 'http-idem-1', paymentRequest, charge);
    const second = await service.execute('payments.create', 'http-idem-1', paymentRequest, charge);

    expect(gatewayCalls).toBe(1);
    expect(first.result.status).toBe('SUCCEEDED');
    expect(second.replayed).toBe(true);
    expect(second.result.transactionRef).toBe(first.result.transactionRef);
    // Провайдер видел ровно один инвойс — повторного списания не было.
    const verified = await gateway.verifyPayment({
      transactionRef: first.result.transactionRef,
      paymentId: paymentRequest.paymentId,
      amountMinor: paymentRequest.amountMinor,
      currency: paymentRequest.currency,
    });
    expect(verified.status).toBe('SUCCEEDED');
  });

  it('повторный запрос с тем же ключом, но другой суммой отклоняется без списания', async () => {
    const provider = new DemoPaymentProvider();
    const gateway = new DemoPaymentGatewayAdapter(provider);
    const service = new IdempotencyService(new InMemoryIdempotencyStore());

    const base = {
      paymentId: 'p-1',
      orderId: 'o-1',
      currency: 'RUB' as const,
      description: 'Заказ №A-201',
      idempotencyKey: 'inner-1',
    };

    await service.execute('payments.create', 'http-idem-2', { ...base, amountMinor: 100_000 }, () =>
      gateway.createPayment({ ...base, amountMinor: 100_000 }),
    );

    let gatewayCalls = 0;
    const error = await service
      .execute('payments.create', 'http-idem-2', { ...base, amountMinor: 999_900 }, () => {
        gatewayCalls += 1;
        return gateway.createPayment({ ...base, amountMinor: 999_900 });
      })
      .catch((e: unknown) => e);

    expect((error as PaymentError).code).toBe('IDEMPOTENCY_CONFLICT');
    expect(gatewayCalls).toBe(0);
  });
});
