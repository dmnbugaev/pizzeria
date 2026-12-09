import { describe, expect, it } from 'vitest';
import { PaymentCreator } from './payment-creator.js';
import {
  OnlinePaymentCreator,
  OnlinePaymentHandler,
} from './online-payment.creator.js';
import {
  DeferredPaymentCreator,
  DeferredPaymentHandler,
} from './deferred-payment.creator.js';
import type {
  PaymentHandler,
  PaymentInitializationCommand,
} from './payment-handler.js';
import { PaymentError } from '../domain/payment.errors.js';
import type {
  CreatePaymentRequest,
  GatewayPayment,
  PaymentGateway,
  RefundPaymentRequest,
  VerifyPaymentRequest,
} from '../domain/payment-gateway.port.js';

function command(overrides: Partial<PaymentInitializationCommand> = {}): PaymentInitializationCommand {
  return {
    paymentId: 'p-1',
    orderId: 'o-1',
    amountMinor: 150_000,
    currency: 'RUB',
    description: 'Заказ №A-300',
    idempotencyKey: 'idem-1',
    ...overrides,
  };
}

function stubGateway(overrides: Partial<PaymentGateway> = {}): PaymentGateway & {
  createCalls: CreatePaymentRequest[];
  verifyCalls: VerifyPaymentRequest[];
} {
  const calls = { createCalls: [] as CreatePaymentRequest[], verifyCalls: [] as VerifyPaymentRequest[] };
  return {
    providerName: 'stub',
    ...calls,
    createPayment(request: CreatePaymentRequest): Promise<GatewayPayment> {
      calls.createCalls.push(request);
      return Promise.resolve({ transactionRef: 'ref-1', status: 'SUCCEEDED' });
    },
    verifyPayment(request: VerifyPaymentRequest): Promise<GatewayPayment> {
      calls.verifyCalls.push(request);
      return Promise.resolve({ transactionRef: request.transactionRef, status: 'SUCCEEDED' });
    },
    refundPayment(_request: RefundPaymentRequest) {
      return Promise.resolve({ refundRef: 'rf-1', status: 'SUCCEEDED' as const });
    },
    ...overrides,
  };
}

describe('PaymentCreator (фабричный метод)', () => {
  it('наследники используют общий сценарий initialize и создают разные обработчики', async () => {
    const gateway = stubGateway();
    const online = new OnlinePaymentCreator(gateway);
    const deferred = new DeferredPaymentCreator();

    const onlineResult = await online.initialize(command());
    const deferredResult = await deferred.initialize(command());

    expect(onlineResult.handler).toBeInstanceOf(OnlinePaymentHandler);
    expect(deferredResult.handler).toBeInstanceOf(DeferredPaymentHandler);
    expect(onlineResult.handler.method).toBe('ONLINE');
    expect(deferredResult.handler.method).toBe('ON_RECEIPT');
    expect(online).toBeInstanceOf(PaymentCreator);
    expect(deferred).toBeInstanceOf(PaymentCreator);
  });

  it('онлайн-оплата проходит через шлюз и возвращает SUCCEEDED', async () => {
    const gateway = stubGateway();
    const creator = new OnlinePaymentCreator(gateway);

    const { outcome } = await creator.initialize(command({ amountMinor: 199_900 }));

    expect(outcome.status).toBe('SUCCEEDED');
    expect(outcome.transactionRef).toBe('ref-1');
    expect(outcome.message).toBe('Оплата успешно проведена');
    expect(gateway.createCalls).toHaveLength(1);
    expect(gateway.createCalls[0]?.amountMinor).toBe(199_900);
  });

  it('промежуточный статус подтверждается контрольным verifyPayment', async () => {
    const gateway = stubGateway({
      createPayment(request: CreatePaymentRequest): Promise<GatewayPayment> {
        return Promise.resolve({ transactionRef: `ref-${request.paymentId}`, status: 'PENDING' });
      },
    });
    const creator = new OnlinePaymentCreator(gateway);

    const { outcome } = await creator.initialize(command());

    // verify получает и ссылку, и ожидаемые реквизиты платежа для сверки.
    expect(gateway.verifyCalls).toEqual([
      {
        transactionRef: 'ref-p-1',
        paymentId: 'p-1',
        amountMinor: 150_000,
        currency: 'RUB',
      },
    ]);
    expect(outcome.status).toBe('SUCCEEDED');
  });

  it('устойчивый PENDING провайдера возвращается как PENDING, а не FAILED', async () => {
    const gateway = stubGateway({
      createPayment(): Promise<GatewayPayment> {
        return Promise.resolve({ transactionRef: 'ref-pending', status: 'PENDING' });
      },
      verifyPayment(): Promise<GatewayPayment> {
        return Promise.resolve({ transactionRef: 'ref-pending', status: 'PENDING' });
      },
    });
    const creator = new OnlinePaymentCreator(gateway);

    const { outcome } = await creator.initialize(command());

    expect(outcome.status).toBe('PENDING');
    expect(outcome.transactionRef).toBe('ref-pending');
    expect(outcome.message).toBe('Платёж принят в обработку платёжным провайдером');
    expect(outcome.failureCode).toBeUndefined();
  });

  it('расхождение сверки verifyPayment пробрасывается (без PAID и без FAILED-исхода)', async () => {
    const mismatch = new PaymentError(
      'PAYMENT_PROVIDER_UNAVAILABLE',
      'Платёжный провайдер вернул чужой или искажённый инвойс.',
      { retryable: true },
    );
    const gateway = stubGateway({
      createPayment(): Promise<GatewayPayment> {
        return Promise.resolve({ transactionRef: 'ref-x', status: 'PENDING' });
      },
      verifyPayment(): Promise<GatewayPayment> {
        return Promise.reject(mismatch);
      },
    });
    const creator = new OnlinePaymentCreator(gateway);

    const error = await creator.initialize(command()).catch((e: unknown) => e);

    expect(error).toBe(mismatch);
    expect((error as PaymentError).retryable).toBe(true);
  });

  it('отказ шлюза возвращает FAILED с русским сообщением (не исключение)', async () => {
    const gateway = stubGateway({
      createPayment(): Promise<GatewayPayment> {
        return Promise.resolve({
          transactionRef: 'ref-x',
          status: 'FAILED',
          failureCode: 'INSUFFICIENT_FUNDS',
          failureMessage: 'Недостаточно средств на карте.',
        });
      },
    });
    const creator = new OnlinePaymentCreator(gateway);

    const { outcome } = await creator.initialize(command());

    expect(outcome.status).toBe('FAILED');
    expect(outcome.failureCode).toBe('INSUFFICIENT_FUNDS');
    expect(outcome.message).toBe('Недостаточно средств на карте.');
  });

  it('передаёт управляемый отказ через доменный порт без опций провайдера', async () => {
    const calls: CreatePaymentRequest[] = [];
    const gateway = stubGateway({
      createPayment(request: CreatePaymentRequest): Promise<GatewayPayment> {
        calls.push(request);
        return Promise.resolve(
          request.simulateFailure
            ? {
                transactionRef: 'ref-declined',
                status: 'FAILED',
                failureCode: 'CARD_DECLINED',
                failureMessage: 'Банк отклонил операцию.',
              }
            : { transactionRef: 'ref-1', status: 'SUCCEEDED' },
        );
      },
    });

    const { outcome } = await new OnlinePaymentCreator(gateway).initialize(
      command({ idempotencyKey: 'payment-1/attempt-1', simulateFailure: true }),
    );

    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      idempotencyKey: 'payment-1/attempt-1',
      simulateFailure: true,
    });
    expect(outcome).toMatchObject({ status: 'FAILED', failureCode: 'CARD_DECLINED' });
    expect(gateway.verifyCalls).toHaveLength(0);
  });

  it('отложенная оплата не обращается к шлюзу и возвращает DEFERRED', async () => {
    const creator = new DeferredPaymentCreator();

    const { outcome } = await creator.initialize(command());

    expect(outcome.status).toBe('DEFERRED');
    expect(outcome.message).toContain('Оплата при получении');
    expect(outcome.transactionRef).toBeUndefined();
  });

  it('отложенная оплата сверх лимита отклоняется на этапе prepare', async () => {
    const creator = new DeferredPaymentCreator(100_000);

    const error = await creator
      .initialize(command({ amountMinor: 100_001 }))
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(PaymentError);
    expect((error as PaymentError).code).toBe('UNSUPPORTED_PAYMENT_METHOD');
  });

  it('общая валидация одинакова для всех наследников (наследование сценария)', async () => {
    const creators: PaymentCreator[] = [
      new OnlinePaymentCreator(stubGateway()),
      new DeferredPaymentCreator(),
    ];

    for (const creator of creators) {
      const zeroAmount = await creator
        .initialize(command({ amountMinor: 0 }))
        .catch((e: unknown) => e);
      expect((zeroAmount as PaymentError).code).toBe('INVALID_PAYMENT_AMOUNT');

      const noKey = await creator
        .initialize(command({ idempotencyKey: ' ' }))
        .catch((e: unknown) => e);
      expect((noKey as PaymentError).code).toBe('INVALID_PAYMENT_COMMAND');
    }
  });

  it('не switch-only: поведение задаётся классом обработчика, а не ветвлением', async () => {
    class CashDeskPaymentHandler implements PaymentHandler {
      readonly method = 'ON_RECEIPT' as const;
      prepare(): Promise<void> {
        return Promise.resolve();
      }
      execute(): ReturnType<PaymentHandler['execute']> {
        return Promise.resolve({
          method: this.method,
          status: 'DEFERRED',
          message: 'Оплата на кассе ресторана',
        });
      }
    }
    class CashDeskPaymentCreator extends PaymentCreator {
      protected createPaymentHandler(): PaymentHandler {
        return new CashDeskPaymentHandler();
      }
    }

    const { handler, outcome } = await new CashDeskPaymentCreator().initialize(command());

    expect(handler).toBeInstanceOf(CashDeskPaymentHandler);
    expect(outcome.message).toBe('Оплата на кассе ресторана');
  });
});
