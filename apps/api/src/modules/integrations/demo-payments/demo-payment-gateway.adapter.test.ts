import { describe, expect, it } from 'vitest';
import {
  DemoPaymentGatewayAdapter,
  minorUnitsToProviderAmount,
} from './demo-payment-gateway.adapter.js';
import { DemoPaymentProvider } from './demo-payment-provider.js';
import { DemoProviderError } from './demo-payment-provider.types.js';
import { PaymentError } from '../../payments/domain/payment.errors.js';
import type {
  CreatePaymentRequest,
  VerifyPaymentRequest,
} from '../../payments/domain/payment-gateway.port.js';

function request(overrides: Partial<CreatePaymentRequest> = {}): CreatePaymentRequest {
  return {
    paymentId: '7c9e6679-7425-40de-944b-e07fc1f90ae7',
    orderId: '9b2f1b3c-1111-4a2b-9c3d-1234567890ab',
    amountMinor: 199_000,
    currency: 'RUB',
    description: 'Заказ пиццы №A-100',
    idempotencyKey: '3fa85f64-5717-4562-b3fc-2c963f66afa6',
    ...overrides,
  };
}

/** Запрос сверки состояния: ссылка + ожидаемые реквизиты исходного платежа. */
function verifyRequest(
  transactionRef: string,
  overrides: Partial<VerifyPaymentRequest> = {},
): VerifyPaymentRequest {
  return {
    transactionRef,
    paymentId: '7c9e6679-7425-40de-944b-e07fc1f90ae7',
    amountMinor: 199_000,
    currency: 'RUB',
    ...overrides,
  };
}

describe('minorUnitsToProviderAmount', () => {
  it('переводит копейки в строку major units провайдера', () => {
    expect(minorUnitsToProviderAmount(199_000)).toBe('1990.00');
    expect(minorUnitsToProviderAmount(5)).toBe('0.05');
    expect(minorUnitsToProviderAmount(1_234_567)).toBe('12345.67');
  });

  it('отклоняет нецелые и отрицательные суммы', () => {
    expect(() => minorUnitsToProviderAmount(1.5)).toThrow();
    expect(() => minorUnitsToProviderAmount(-100)).toThrow();
  });
});

describe('DemoPaymentGatewayAdapter', () => {
  it('переводит успешный платёж: статус, invoice reference и transaction id', async () => {
    const provider = new DemoPaymentProvider();
    const gateway = new DemoPaymentGatewayAdapter(provider);

    const payment = await gateway.createPayment(request());

    expect(payment.status).toBe('SUCCEEDED');
    expect(payment.transactionRef).toMatch(/^INV-\d{6}$/);
    expect(payment.operationId).toMatch(/^txn_\d{8}$/);
  });

  it('переводит отказ по суффиксу суммы: xx.01 → INSUFFICIENT_FUNDS с русским сообщением', async () => {
    const gateway = new DemoPaymentGatewayAdapter(new DemoPaymentProvider());

    const payment = await gateway.createPayment(
      request({ amountMinor: 199_001, idempotencyKey: 'key-declined-1' }),
    );

    expect(payment.status).toBe('FAILED');
    expect(payment.failureCode).toBe('INSUFFICIENT_FUNDS');
    expect(payment.failureMessage).toBe('Недостаточно средств на карте.');
    expect(payment.operationId).toBeUndefined();
  });

  it('переводит явные сценарии отказа провайдера (антифрод)', async () => {
    const provider = new DemoPaymentProvider({
      declineByClientRef: { '7c9e6679-7425-40de-944b-e07fc1f90ae7': 'FRAUD_SUSPECTED' },
    });
    const gateway = new DemoPaymentGatewayAdapter(provider);

    const payment = await gateway.createPayment(request());

    expect(payment.status).toBe('FAILED');
    expect(payment.failureCode).toBe('FRAUD_SUSPECTED');
  });

  it('verifyPayment читает состояние по доменной ссылке и мапит статусы', async () => {
    const gateway = new DemoPaymentGatewayAdapter(new DemoPaymentProvider());
    const created = await gateway.createPayment(request());

    const verified = await gateway.verifyPayment(verifyRequest(created.transactionRef));

    expect(verified.status).toBe('SUCCEEDED');
    expect(verified.transactionRef).toBe(created.transactionRef);
    expect(verified.operationId).toBe(created.operationId);
  });

  it('verifyPayment для чужой ссылки → PAYMENT_NOT_FOUND', async () => {
    const gateway = new DemoPaymentGatewayAdapter(new DemoPaymentProvider());

    const error = await gateway.verifyPayment(verifyRequest('INV-999999')).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(PaymentError);
    expect((error as PaymentError).code).toBe('PAYMENT_NOT_FOUND');
  });

  it('refundPayment переводит возврат: rvsl_... → refundRef, частичный возврат', async () => {
    const gateway = new DemoPaymentGatewayAdapter(new DemoPaymentProvider());
    const created = await gateway.createPayment(request());

    const refund = await gateway.refundPayment({
      transactionRef: created.transactionRef,
      amountMinor: 50_000,
      reason: 'Отмена позиции',
      idempotencyKey: 'refund-key-1',
    });

    expect(refund.status).toBe('SUCCEEDED');
    expect(refund.refundRef).toMatch(/^rvsl_\d{8}$/);

    // После частичного возврата инвойс остаётся SUCCEEDED (PARTIALLY_REVERSED).
    const verified = await gateway.verifyPayment(verifyRequest(created.transactionRef));
    expect(verified.status).toBe('SUCCEEDED');
  });

  it('полный возврат переводит инвойс в CANCELLED (REVERSED у провайдера)', async () => {
    const gateway = new DemoPaymentGatewayAdapter(new DemoPaymentProvider());
    const created = await gateway.createPayment(request());

    await gateway.refundPayment({
      transactionRef: created.transactionRef,
      amountMinor: 199_000,
      reason: 'Полная отмена заказа',
      idempotencyKey: 'refund-key-2',
    });

    const verified = await gateway.verifyPayment(verifyRequest(created.transactionRef));
    expect(verified.status).toBe('CANCELLED');
  });

  it('возврат сверх списанной суммы → REFUND_EXCEEDS_CAPTURED', async () => {
    const gateway = new DemoPaymentGatewayAdapter(new DemoPaymentProvider());
    const created = await gateway.createPayment(request());

    const error = await gateway
      .refundPayment({
        transactionRef: created.transactionRef,
        amountMinor: 200_000,
        reason: 'Попытка избыточного возврата',
        idempotencyKey: 'refund-key-3',
      })
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(PaymentError);
    expect((error as PaymentError).code).toBe('REFUND_EXCEEDS_CAPTURED');
  });

  it('возврат по отклонённому платежу → REFUND_NOT_ALLOWED', async () => {
    const gateway = new DemoPaymentGatewayAdapter(new DemoPaymentProvider());
    const declined = await gateway.createPayment(
      request({ amountMinor: 100_004, idempotencyKey: 'key-declined-2' }),
    );
    expect(declined.status).toBe('FAILED');

    const error = await gateway
      .refundPayment({
        transactionRef: declined.transactionRef,
        amountMinor: 100_004,
        reason: 'Возврат по несписанному платежу',
        idempotencyKey: 'refund-key-4',
      })
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(PaymentError);
    expect((error as PaymentError).code).toBe('REFUND_NOT_ALLOWED');
  });

  it('временная недоступность эквайера (xx.03) мапится в FAILED с PROVIDER_UNAVAILABLE', async () => {
    const gateway = new DemoPaymentGatewayAdapter(new DemoPaymentProvider());

    const payment = await gateway.createPayment(
      request({ amountMinor: 500_003, idempotencyKey: 'key-down' }),
    );

    expect(payment.status).toBe('FAILED');
    expect(payment.failureCode).toBe('PROVIDER_UNAVAILABLE');
  });

  it('неизвестная ошибка провайдера маскируется доменной ошибкой', async () => {
    const provider = new DemoPaymentProvider();
    provider.issueInvoice = () => {
      throw new DemoProviderError('MALFORMED_REQUEST', 'bad');
    };
    const gateway = new DemoPaymentGatewayAdapter(provider);

    const error = await gateway.createPayment(request()).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(PaymentError);
    expect((error as PaymentError).code).toBe('INVALID_PAYMENT_COMMAND');
  });

  it('отклоняет ответ провайдера с чужими clientRef/суммой (повреждённый replay)', async () => {
    const provider = new DemoPaymentProvider();
    const gateway = new DemoPaymentGatewayAdapter(provider);
    // Подменяем ответ: провайдер «вернул» инвойс с реквизитами другого платежа.
    provider.issueInvoice = () => ({
      invoiceReference: 'INV-000999',
      clientRef: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
      status: 'CAPTURED',
      amount: '1.00',
      currency: 'RUB',
      capturedTotal: '1.00',
      reversedTotal: '0.00',
    });

    const error = await gateway
      .createPayment(request({ idempotencyKey: 'mismatch-key-1' }))
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(PaymentError);
    expect((error as PaymentError).code).toBe('PAYMENT_PROVIDER_UNAVAILABLE');
  });

  it('доменный simulateFailure переводится в отказ нового инвойса, но не меняет replay', async () => {
    const provider = new DemoPaymentProvider();
    const gateway = new DemoPaymentGatewayAdapter(provider);

    const declined = await gateway.createPayment(request({ simulateFailure: true }));
    expect(declined.status).toBe('FAILED');
    expect(declined.failureCode).toBe('CARD_DECLINED');

    // Replay по тому же ключу возвращает сохранённый DECLINED-инвойс даже без override.
    const replayed = await gateway.createPayment(request());
    expect(replayed.status).toBe('FAILED');
    expect(replayed.transactionRef).toBe(declined.transactionRef);

    // Новый ключ без override → успешный инвойс (override не «протекает» между вызовами).
    const clean = await gateway.createPayment(
      request({ idempotencyKey: '11111111-2222-3333-4444-555555555555' }),
    );
    expect(clean.status).toBe('SUCCEEDED');
  });

  it('replay с другим payload под тем же ключом провайдера → IDEMPOTENCY_CONFLICT', async () => {
    const gateway = new DemoPaymentGatewayAdapter(new DemoPaymentProvider());
    await gateway.createPayment(request());

    const error = await gateway
      .createPayment(request({ amountMinor: 999_900 }))
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(PaymentError);
    expect((error as PaymentError).code).toBe('IDEMPOTENCY_CONFLICT');
  });

  it('verifyPayment отклоняет подменённый ответ провайдера (чужой invoice reference)', async () => {
    const provider = new DemoPaymentProvider();
    const gateway = new DemoPaymentGatewayAdapter(provider);
    const created = await gateway.createPayment(request());
    // Подмена: провайдер «вернул» по запрошенной ссылке чужой инвойс.
    provider.getInvoiceState = () => ({
      invoiceReference: 'INV-000555',
      clientRef: '7c9e6679-7425-40de-944b-e07fc1f90ae7',
      status: 'CAPTURED',
      amount: '1990.00',
      currency: 'RUB',
      capturedTotal: '1990.00',
      reversedTotal: '0.00',
    });

    const error = await gateway
      .verifyPayment(verifyRequest(created.transactionRef))
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(PaymentError);
    expect((error as PaymentError).code).toBe('PAYMENT_PROVIDER_UNAVAILABLE');
    expect((error as PaymentError).retryable).toBe(true);
  });

  it('verifyPayment отклоняет расхождение clientRef/суммы/валюты с ожидаемыми реквизитами', async () => {
    const provider = new DemoPaymentProvider();
    const gateway = new DemoPaymentGatewayAdapter(provider);
    const created = await gateway.createPayment(request());

    // Подмена clientRef: инвойс принадлежит другому платежу.
    const foreignClientRef = await gateway
      .verifyPayment(verifyRequest(created.transactionRef, { paymentId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee' }))
      .catch((e: unknown) => e);
    expect(foreignClientRef).toBeInstanceOf(PaymentError);
    expect((foreignClientRef as PaymentError).code).toBe('PAYMENT_PROVIDER_UNAVAILABLE');
    expect((foreignClientRef as PaymentError).retryable).toBe(true);

    // Подмена суммы: ожидаемая сумма не совпала с инвойсом.
    const wrongAmount = await gateway
      .verifyPayment(verifyRequest(created.transactionRef, { amountMinor: 199_001 }))
      .catch((e: unknown) => e);
    expect(wrongAmount).toBeInstanceOf(PaymentError);
    expect((wrongAmount as PaymentError).code).toBe('PAYMENT_PROVIDER_UNAVAILABLE');
  });

  it('отложенное списание: ISSUED → PENDING на create и verify, settle → SUCCEEDED; replay не создаёт второй инвойс', async () => {
    const provider = new DemoPaymentProvider();
    const gateway = new DemoPaymentGatewayAdapter(provider);
    provider.holdInvoicesForClient('7c9e6679-7425-40de-944b-e07fc1f90ae7');

    const created = await gateway.createPayment(request());
    expect(created.status).toBe('PENDING');
    expect(created.operationId).toBeUndefined();

    // Идемпотентный replay по тому же ключу возвращает тот же ISSUED-инвойс.
    const replayed = await gateway.createPayment(request());
    expect(replayed.status).toBe('PENDING');
    expect(replayed.transactionRef).toBe(created.transactionRef);

    // Контрольная сверка: инвойс ещё не захвачен — PENDING, это не отказ.
    const stillPending = await gateway.verifyPayment(verifyRequest(created.transactionRef));
    expect(stillPending.status).toBe('PENDING');
    expect(stillPending.transactionRef).toBe(created.transactionRef);

    // Эквайер завершил отложенное списание — следующий reconcile видит успех.
    provider.settleIssuedInvoice(created.transactionRef);
    const settled = await gateway.verifyPayment(verifyRequest(created.transactionRef));
    expect(settled.status).toBe('SUCCEEDED');
    expect(settled.operationId).toMatch(/^txn_\d{8}$/);

    // Повторный settle идемпотентен: новой транзакции списания нет.
    const settledAgain = provider.settleIssuedInvoice(created.transactionRef);
    expect(settledAgain.lastTransactionId).toBe(settled.operationId);
  });

  it('refundPayment идемпотентен по ключу: replay тот же refundRef, конфликт суммы → ошибка', async () => {
    const gateway = new DemoPaymentGatewayAdapter(new DemoPaymentProvider());
    const created = await gateway.createPayment(request());

    const first = await gateway.refundPayment({
      transactionRef: created.transactionRef,
      amountMinor: 50_000,
      reason: 'Частичный возврат',
      idempotencyKey: 'refund-idem-1',
    });
    const replayed = await gateway.refundPayment({
      transactionRef: created.transactionRef,
      amountMinor: 50_000,
      reason: 'Частичный возврат',
      idempotencyKey: 'refund-idem-1',
    });
    expect(replayed.refundRef).toBe(first.refundRef);

    const conflict = await gateway
      .refundPayment({
        transactionRef: created.transactionRef,
        amountMinor: 60_000,
        reason: 'Другая сумма под тем же ключом',
        idempotencyKey: 'refund-idem-1',
      })
      .catch((e: unknown) => e);
    expect(conflict).toBeInstanceOf(PaymentError);
    expect((conflict as PaymentError).code).toBe('IDEMPOTENCY_CONFLICT');
  });
});
