import { createHash } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { Prisma, type Payment as PaymentRow } from '@prisma/client';
import type { AuthUser } from '@anime-pizza/contracts';
import { DomainError } from '../../common/domain-error.js';
import { PrismaService } from '../../infrastructure/prisma/prisma.service.js';
import { OrderContext, type OrderTransition } from '../orders/domain/index.js';
import { DemoPaymentProvider } from '../integrations/demo-payments/demo-payment-provider.js';
import { DemoPaymentGatewayAdapter } from '../integrations/demo-payments/demo-payment-gateway.adapter.js';
import {
  assertDemoPaymentsAllowed,
  isDemoSimulationAllowed,
} from '../integrations/demo-payments/demo-payment-production-gate.js';
import { PaymentError } from './domain/payment.errors.js';
import { OnlinePaymentCreator } from './factory/online-payment.creator.js';
import type { PaymentInitiationOutcome } from './factory/payment-handler.js';

const IDEMPOTENCY_TTL_MS = 86_400_000;

export interface OnlinePaymentResponse {
  orderId: string;
  status: string;
  /** PENDING — провайдер принял платёж в обработку: это НЕ отказ, заказ остаётся PENDING_PAYMENT. */
  paymentStatus: 'PAID' | 'PENDING' | 'FAILED';
  transactionRef: string | null;
  version: number;
  message: string;
}

export interface CollectPaymentResponse {
  orderId: string;
  paymentStatus: string;
  message: string;
}

export interface RefundResponse {
  orderId: string;
  refundId: string;
  status: 'REFUNDED' | 'REFUND_FAILED';
  providerRef: string | null;
}

type OrderWithPayment = Omit<
  Prisma.OrderGetPayload<{ include: { payment: true; customer: true } }>,
  'payment'
> & { payment: PaymentRow };

/**
 * Финансовые операции над платежами. Инварианты безопасности:
 *
 *  - Идемпотентность клиентского ключа — атомарный claim записи
 *    `IdempotencyRecord` (INSERT, гонка разрешается уникальным индексом
 *    (scope, key) и P2002): same key + same payload → replay исходного
 *    ответа, other payload → 409. Запись без ответа (crash держателя)
 *    разрешает takeover: однократность финансового эффекта обеспечивают
 *    внутренние механизмы.
 *  - Онлайн-оплата: ДО вызова провайдера фиксируется PaymentAttempt в
 *    статусе PROCESSING с уникальным operationKey; провайдер вызывается со
 *    стабильным ключом `paymentId/attemptId`, поэтому crash после вызова
 *    реконсилируется повтором (replay инвойса) без зависших состояний и
 *    без двойного списания. Параллельные запросы с разными ключами
 *    принимают (adopt) одну и ту же PROCESSING-попытку → два CAPTURED
 *    невозможны.
 *  - Промежуточный PENDING/PROCESSING от провайдера — НЕ отказ: попытка
 *    остаётся PROCESSING, платёж PENDING, заказ PENDING_PAYMENT; ответ с
 *    paymentStatus PENDING НЕ кэшируется в IdempotencyRecord, поэтому
 *    same-key повтор заново выполняет reconcile той же попытки с тем же
 *    provider key (без второго инвойса), а терминальный ответ кэшируется.
 *    Реконсиляция существующей PROCESSING-попытки допустима в любом статусе
 *    заказа (заказ могли отменить, пока провайдер держал инвойс): деньги
 *    финализируются без перехода заказа, возврат — штатным сценарием.
 *    Создание НОВОЙ попытки по-прежнему только из PENDING_PAYMENT/
 *    PAYMENT_FAILED.
 *  - Финализация — под row lock платежа (SELECT ... FOR UPDATE) с
 *    conditional version update заказа; параллельный финализатор принимает
 *    уже зафиксированный результат вместо повторной записи.
 *  - Возврат: одна PENDING-запись Refund на платёж (в т.ч. созданная
 *    отменой заказа), стабильный provider key `refund:<refundId>`,
 *    failed-возврат виден (REFUND_FAILED) и retryable.
 *  - Неожиданные ошибки и P2002 маскируются доменными ошибками без
 *    внутренних деталей; запись идемпотентности освобождается, чтобы
 *    клиент мог повторить операцию.
 */
@Injectable()
export class PaymentOperationsService {
  private readonly logger = new Logger(PaymentOperationsService.name);
  private readonly provider = new DemoPaymentProvider();
  private readonly gateway = new DemoPaymentGatewayAdapter(this.provider);

  constructor(private readonly prisma: PrismaService) {
    // Fail-fast: DemoPay не должен молча работать в production.
    assertDemoPaymentsAllowed();
  }

  /** Оплата заказа онлайн (endpoint POST /orders/:id/payments). */
  async payOnline(user: AuthUser, orderId: string, idempotencyKey: string, simulateFailure = false) {
    if (user.role !== 'CUSTOMER') throw new DomainError('ACCESS_DENIED');
    this.assertSimulationAllowed(simulateFailure);
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, customerId: user.id },
      include: { payment: true },
    });
    if (!order?.payment) throw new DomainError('NOT_FOUND', 'Платёж не найден.');
    return this.runOnlinePayment(user, order.id, order.payment.id, idempotencyKey, simulateFailure);
  }

  /**
   * Повтор оплаты (endpoint POST /payments/:id/retry).
   * Принимает идентификатор ПЛАТЕЖА (Payment.id). Обратносовместимый alias:
   * если платёж с таким id не найден, id трактуется как orderId — в обоих
   * случаях ownership (заказ принадлежит покупателю) проверяется строго.
   */
  async retryPayment(user: AuthUser, paymentId: string, idempotencyKey: string, simulateFailure = false) {
    if (user.role !== 'CUSTOMER') throw new DomainError('ACCESS_DENIED');
    this.assertSimulationAllowed(simulateFailure);
    const payment = await this.prisma.payment.findUnique({
      where: { id: paymentId },
      include: { order: true },
    });
    if (payment) {
      if (payment.order.customerId !== user.id) throw new DomainError('NOT_FOUND', 'Платёж не найден.');
      return this.runOnlinePayment(user, payment.orderId, payment.id, idempotencyKey, simulateFailure);
    }
    // Legacy alias: orderId.
    const order = await this.prisma.order.findFirst({
      where: { id: paymentId, customerId: user.id },
      include: { payment: true },
    });
    if (!order?.payment) throw new DomainError('NOT_FOUND', 'Платёж не найден.');
    return this.runOnlinePayment(user, order.id, order.payment.id, idempotencyKey, simulateFailure);
  }

  private async runOnlinePayment(
    user: AuthUser,
    orderId: string,
    paymentId: string,
    idempotencyKey: string,
    simulateFailure: boolean,
  ): Promise<OnlinePaymentResponse> {
    const scope = `online-payment:${user.id}`;
    const requestHash = this.hash({ paymentId, simulateFailure });
    const replay = await this.claimIdempotency(scope, idempotencyKey, requestHash);
    if (replay !== null) return replay as OnlinePaymentResponse;
    try {
      const response = await this.executeOnlinePayment(user, orderId, idempotencyKey, simulateFailure);
      // Промежуточный PENDING НЕ фиксируем как окончательный ответ: запись
      // остаётся без responseBody, и same-key повтор заново выполнит
      // reconcile той же PROCESSING-попытки (provider key неизменен, второго
      // инвойса не будет). Терминальные ответы кэшируются как обычно.
      if (response.paymentStatus === 'PENDING') return response;
      return await this.completeIdempotency(scope, idempotencyKey, response);
    } catch (error) {
      await this.releaseIdempotency(scope, idempotencyKey, requestHash);
      throw this.toPublicError(error);
    }
  }

  private async executeOnlinePayment(
    user: AuthUser,
    orderId: string,
    idempotencyKey: string,
    simulateFailure: boolean,
  ): Promise<OnlinePaymentResponse> {
    // Фаза A: под блокировкой платежа создаём/принимаем PROCESSING-попытку.
    const claim = await this.prisma.$transaction(async (transaction) => {
      const current = await this.lockAndLoadOrder(transaction, orderId);
      const paymentId = current.payment.id;
      const operationKey = `pay:${paymentId}:${idempotencyKey}`;

      const own = await transaction.paymentAttempt.findUnique({ where: { operationKey } });
      if (own && (own.status === 'SUCCEEDED' || own.status === 'FAILED')) {
        // Повтор после crash между финализацией и записью ответа: восстанавливаем ответ.
        return { kind: 'finalized' as const, attempt: own, order: current };
      }
      if (current.payment.status === 'PAID') {
        throw new DomainError('INVALID_ORDER_TRANSITION', 'Онлайн-оплата недоступна в текущем состоянии заказа.');
      }
      if (current.paymentMethod !== 'ONLINE' || !['PENDING', 'FAILED'].includes(current.payment.status)) {
        throw new DomainError('INVALID_ORDER_TRANSITION', 'Онлайн-оплата недоступна в текущем состоянии заказа.');
      }
      // Реконсиляция СУЩЕСТВУЮЩЕЙ PROCESSING-попытки разрешена независимо от
      // текущего статуса заказа: заказ мог быть отменён, пока провайдер
      // держал инвойс. Бросать попытку недопустимо — деньги могли списаться;
      // финализация без перехода заказа выполняется в фазе C, новый инвойс
      // не создаётся (provider key прежний: paymentId/attemptId).
      if (own) {
        // Собственная застрявшая PROCESSING-попытка (crash после provider call
        // или промежуточный PENDING провайдера).
        return { kind: 'claimed' as const, attempt: own, order: current };
      }
      const inFlight = await transaction.paymentAttempt.findFirst({
        where: { paymentId, status: 'PROCESSING' },
        orderBy: { attemptNo: 'desc' },
      });
      if (inFlight) {
        // Чужая незавершённая попытка: принимаем её, provider key остаётся
        // стабильным `paymentId/attemptId` → провайдер отдаст replay инвойса.
        return { kind: 'claimed' as const, attempt: inFlight, order: current };
      }
      // Создание НОВОЙ попытки — только из состояний ожидания/повтора оплаты.
      if (!['PENDING_PAYMENT', 'PAYMENT_FAILED'].includes(current.status)) {
        throw new DomainError('INVALID_ORDER_TRANSITION', 'Онлайн-оплата недоступна в текущем состоянии заказа.');
      }
      const maxAttempt = await transaction.paymentAttempt.aggregate({
        where: { paymentId },
        _max: { attemptNo: true },
      });
      const attempt = await transaction.paymentAttempt.create({
        data: {
          paymentId,
          attemptNo: (maxAttempt._max.attemptNo ?? 0) + 1,
          amount: current.payment.amount,
          status: 'PROCESSING',
          operationKey,
        },
      });
      return { kind: 'claimed' as const, attempt, order: current };
    });

    if (claim.kind === 'finalized') {
      return this.buildOnlineResponse(claim.order, claim.attempt);
    }

    // Фаза B: вызов провайдера со стабильным ключом `paymentId/attemptId`.
    const { attempt, order } = claim;
    const providerKey = `${order.payment.id}/${attempt.id}`;
    let gatewayResult: PaymentInitiationOutcome;
    try {
      const { outcome } = await new OnlinePaymentCreator(this.gateway).initialize({
        paymentId: order.payment.id,
        orderId: order.id,
        amountMinor: order.payment.amount,
        currency: 'RUB',
        description: `Заказ ${order.number}`,
        idempotencyKey: providerKey,
        ...(simulateFailure ? { simulateFailure: true } : {}),
        customerEmail: order.customer.email,
      });
      gatewayResult = outcome;
    } catch (error) {
      // Исход неизвестен: попытка остаётся PROCESSING для реконсиляции
      // повторным запросом (тем же или новым клиентским ключом).
      this.logger.warn(
        `Provider call failed for payment ${order.payment.id} attempt ${attempt.id}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      throw error instanceof PaymentError
        ? error
        : new DomainError('PAYMENT_FAILED', 'Платёжный сервис временно недоступен. Повторите попытку позже.');
    }

    // Фаза C: финализация под блокировкой платежа.
    const outcomeStatus = gatewayResult.status;
    if (outcomeStatus === 'PENDING' || outcomeStatus === 'PROCESSING') {
      // Провайдер принял платёж в обработку, но деньги ещё не списаны.
      // Это НЕ отказ: попытка остаётся PROCESSING, платёж и заказ не
      // переходят в FAILED/PAYMENT_FAILED, второй инвойс не создаётся.
      return this.finalizePendingAttempt(orderId, attempt.id, gatewayResult);
    }
    const succeeded = outcomeStatus === 'SUCCEEDED';
    return this.prisma.$transaction(async (transaction) => {
      const current = await this.lockAndLoadOrder(transaction, orderId);
      const fresh = await transaction.paymentAttempt.findUnique({ where: { id: attempt.id } });
      if (!fresh) throw new DomainError('RESOURCE_CONFLICT', 'Платёжная операция конфликтует с текущим состоянием.');
      if (fresh.status === 'SUCCEEDED' || fresh.status === 'FAILED') {
        // Параллельный запрос уже финализировал эту попытку: принимаем результат.
        return this.buildOnlineResponse(current, fresh);
      }

      const finalizeAttempt = transaction.paymentAttempt.updateMany({
        where: { id: fresh.id, status: 'PROCESSING' },
        data: {
          status: succeeded ? 'SUCCEEDED' : 'FAILED',
          providerRef: gatewayResult.transactionRef || null,
          errorCode: succeeded ? null : gatewayResult.failureCode ?? 'PAYMENT_FAILED',
          errorMessage: succeeded ? null : gatewayResult.message ?? 'Оплата не прошла.',
          completedAt: new Date(),
        },
      });

      if (!['PENDING_PAYMENT', 'PAYMENT_FAILED'].includes(current.status)) {
        // Заказ ушёл из состояния оплаты, пока шёл вызов провайдера (например,
        // отменён). Деньги зафиксированы — финализируем платёж и попытку без
        // переходов заказа; возврат доступен штатным сценарием.
        await finalizeAttempt;
        await transaction.payment.update({
          where: { id: current.payment.id },
          data: {
            status: succeeded ? 'PAID' : 'FAILED',
            transactionRef: gatewayResult.transactionRef
              ? `${current.payment.id}:${gatewayResult.transactionRef}`
              : null,
            paidAt: succeeded ? new Date() : null,
            version: { increment: 1 },
          },
        });
        await transaction.notification.create({
          data: {
            userId: current.customerId,
            orderId: current.id,
            channel: 'IN_APP',
            status: 'SENT',
            dedupeKey: `order:${current.id}:${succeeded ? 'PAYMENT_SUCCEEDED' : 'PAYMENT_FAILED'}:${fresh.operationKey ?? fresh.id}`,
            title: succeeded ? 'Оплата прошла' : 'Ошибка оплаты',
            body: succeeded
              ? `Заказ ${current.number} оплачен, но заказ уже изменил состояние.`
              : 'Оплата не прошла. Повторите попытку или отмените заказ.',
          },
        });
        await transaction.outboxEvent.create({
          data: {
            aggregateType: 'Order',
            aggregateId: current.id,
            eventType: succeeded ? 'PaymentSucceeded' : 'PaymentFailed',
            payload: {
              orderId: current.id,
              paymentId: current.payment.id,
              status: current.status,
              version: current.version,
            },
          },
        });
        const finalized = { ...fresh, status: succeeded ? ('SUCCEEDED' as const) : ('FAILED' as const), providerRef: gatewayResult.transactionRef || null, errorMessage: succeeded ? null : gatewayResult.message ?? 'Оплата не прошла.' };
        return this.buildOnlineResponse(current, finalized);
      }

      const context = OrderContext.restore({
        orderId: current.id,
        status: current.status,
        fulfillmentType: current.fulfillmentMethod,
        paymentStatus: current.payment.status === 'PAID' ? 'PAID' : 'UNPAID',
        version: current.version,
      });
      const transitions: OrderTransition[] = [];
      if (current.status === 'PAYMENT_FAILED') {
        transitions.push(context.execute('RETRY_PAYMENT', { actor: { id: user.id, roles: ['CUSTOMER'] } }));
      }
      transitions.push(
        context.execute(succeeded ? 'PAYMENT_SUCCEEDED' : 'PAYMENT_FAILED', {
          actor: { id: 'payment-provider', roles: ['SYSTEM'] },
          ...(succeeded ? {} : { reason: gatewayResult.message ?? 'Оплата отклонена.' }),
        }),
      );
      const updated = await transaction.order.updateMany({
        where: { id: current.id, version: current.version },
        data: { status: context.status, version: { increment: transitions.length } },
      });
      if (updated.count !== 1) throw new DomainError('RESOURCE_CONFLICT');
      await finalizeAttempt;
      await transaction.payment.update({
        where: { id: current.payment.id },
        data: {
          status: succeeded ? 'PAID' : 'FAILED',
          transactionRef: gatewayResult.transactionRef
            ? `${current.payment.id}:${gatewayResult.transactionRef}`
            : null,
          paidAt: succeeded ? new Date() : null,
          version: { increment: 1 },
        },
      });
      for (const [index, transition] of transitions.entries()) {
        await transaction.orderStatusHistory.create({
          data: {
            orderId: current.id,
            fromStatus: transition.from,
            toStatus: transition.to,
            changedById: user.id,
            actorRole: index === 0 && transitions.length > 1 ? 'CUSTOMER' : 'SYSTEM',
            processEventId: transition.bpmnEventId,
            reason: transition.reason ?? null,
          },
        });
      }
      await transaction.notification.create({
        data: {
          userId: current.customerId,
          orderId: current.id,
          channel: 'IN_APP',
          status: 'SENT',
          dedupeKey: `${current.id}:payment:${fresh.operationKey ?? fresh.id}`,
          title: succeeded ? 'Оплата прошла' : 'Ошибка оплаты',
          body: succeeded
            ? `Заказ ${current.number} оплачен и ожидает подтверждения.`
            : 'Оплата не прошла. Повторите попытку или отмените заказ.',
        },
      });
      await transaction.outboxEvent.create({
        data: {
          aggregateType: 'Order',
          aggregateId: current.id,
          eventType: succeeded ? 'PaymentSucceeded' : 'PaymentFailed',
          payload: {
            orderId: current.id,
            paymentId: current.payment.id,
            status: context.status,
            version: context.version,
          },
        },
      });
      return {
        orderId: current.id,
        status: context.status,
        paymentStatus: succeeded ? ('PAID' as const) : ('FAILED' as const),
        transactionRef: gatewayResult.transactionRef || null,
        version: context.version,
        message: succeeded ? 'Оплата успешно выполнена.' : gatewayResult.message ?? 'Оплата не прошла.',
      };
    });
  }

  /**
   * Промежуточный исход онлайн-оплаты: провайдер принял инвойс в обработку,
   * но списания ещё нет. Попытка осознанно НЕ финализируется: остаётся
   * PROCESSING (provider key `paymentId/attemptId` сохраняется), платёж —
   * PENDING, заказ — PENDING_PAYMENT, переходов/уведомлений/событий нет.
   * providerRef фиксируется на попытке без статусного перехода — он нужен
   * для реконсиляции и возможного возврата. Ответ не кэшируется (см.
   * runOnlinePayment): любой повтор с любым клиентским ключом примет ту же
   * PROCESSING-попытку и заново сверится с провайдером.
   */
  private async finalizePendingAttempt(
    orderId: string,
    attemptId: string,
    outcome: PaymentInitiationOutcome,
  ): Promise<OnlinePaymentResponse> {
    return this.prisma.$transaction(async (transaction) => {
      const current = await this.lockAndLoadOrder(transaction, orderId);
      const fresh = await transaction.paymentAttempt.findUnique({ where: { id: attemptId } });
      if (!fresh) throw new DomainError('RESOURCE_CONFLICT', 'Платёжная операция конфликтует с текущим состоянием.');
      if (fresh.status === 'SUCCEEDED' || fresh.status === 'FAILED') {
        // Параллельный запрос уже финализировал эту попытку: принимаем результат.
        return this.buildOnlineResponse(current, fresh);
      }
      if (outcome.transactionRef && fresh.providerRef !== outcome.transactionRef) {
        // Conditional update без смены статуса: гонка с финализатором безопасна.
        await transaction.paymentAttempt.updateMany({
          where: { id: fresh.id, status: 'PROCESSING' },
          data: { providerRef: outcome.transactionRef },
        });
      }
      return {
        orderId: current.id,
        status: current.status,
        paymentStatus: 'PENDING' as const,
        transactionRef: outcome.transactionRef || fresh.providerRef || null,
        version: current.version,
        message: outcome.message,
      };
    });
  }

  /** Сбор отложенной оплаты (оплата при получении). */
  async collectDeferred(user: AuthUser, orderId: string, idempotencyKey: string, simulateFailure = false) {
    this.assertSimulationAllowed(simulateFailure);
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: { payment: true, delivery: true },
    });
    if (!order?.payment) throw new DomainError('NOT_FOUND', 'Заказ не найден.');
    const allowed = user.role === 'ADMIN' || (user.role === 'COURIER' && order.delivery?.courierId === user.id);
    if (!allowed || order.paymentMethod !== 'ON_RECEIPT' || !['READY', 'DELIVERING'].includes(order.status)) {
      throw new DomainError('ACCESS_DENIED', 'Получение оплаты сейчас недоступно.');
    }
    const paymentId = order.payment.id;
    const scope = `collect-payment:${paymentId}`;
    const requestHash = this.hash({ paymentId, simulateFailure });
    const replay = await this.claimIdempotency(scope, idempotencyKey, requestHash);
    if (replay !== null) return replay as CollectPaymentResponse;
    try {
      const response = await this.prisma.$transaction(async (transaction) => {
        await this.lockPayment(transaction, paymentId);
        const current = await transaction.order.findUnique({
          where: { id: orderId },
          include: { payment: true },
        });
        if (!current?.payment) throw new DomainError('NOT_FOUND', 'Заказ не найден.');
        const operationKey = `collect:${paymentId}:${idempotencyKey}`;
        const own = await transaction.paymentAttempt.findUnique({ where: { operationKey } });
        if (own && (own.status === 'SUCCEEDED' || own.status === 'FAILED')) {
          // Повтор после crash между транзакцией и записью ответа.
          return {
            orderId,
            paymentStatus: own.status === 'SUCCEEDED' ? 'PAID' : 'FAILED',
            message:
              own.status === 'SUCCEEDED'
                ? 'Оплата получена.'
                : own.errorMessage ?? 'Оплата не прошла. Заказ нельзя завершить.',
          };
        }
        if (
          current.paymentMethod !== 'ON_RECEIPT' ||
          !['READY', 'DELIVERING'].includes(current.status) ||
          !['DEFERRED', 'FAILED'].includes(current.payment.status)
        ) {
          throw new DomainError('INVALID_ORDER_TRANSITION', 'Получение оплаты сейчас недоступно.');
        }
        const maxAttempt = await transaction.paymentAttempt.aggregate({
          where: { paymentId },
          _max: { attemptNo: true },
        });
        await transaction.paymentAttempt.create({
          data: {
            paymentId,
            attemptNo: (maxAttempt._max.attemptNo ?? 0) + 1,
            amount: current.payment.amount,
            status: simulateFailure ? 'FAILED' : 'SUCCEEDED',
            operationKey,
            errorCode: simulateFailure ? 'PAYMENT_FAILED' : null,
            errorMessage: simulateFailure ? 'Оплата при получении не прошла.' : null,
            completedAt: new Date(),
          },
        });
        const payment = await transaction.payment.update({
          where: { id: paymentId },
          data: {
            status: simulateFailure ? 'FAILED' : 'PAID',
            paidAt: simulateFailure ? null : new Date(),
            version: { increment: 1 },
          },
        });
        await transaction.outboxEvent.create({
          data: {
            aggregateType: 'Order',
            aggregateId: orderId,
            eventType: simulateFailure ? 'PaymentFailed' : 'PaymentSucceeded',
            payload: { orderId, paymentId: payment.id, status: payment.status },
          },
        });
        return {
          orderId,
          paymentStatus: payment.status,
          message: simulateFailure ? 'Оплата не прошла. Заказ нельзя завершить.' : 'Оплата получена.',
        };
      });
      return await this.completeIdempotency(scope, idempotencyKey, response);
    } catch (error) {
      await this.releaseIdempotency(scope, idempotencyKey, requestHash);
      throw this.toPublicError(error);
    }
  }

  /** Возврат платежа (только ADMIN). */
  async refund(user: AuthUser, orderId: string, reason: string, idempotencyKey: string) {
    if (user.role !== 'ADMIN') throw new DomainError('ACCESS_DENIED');
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: { payment: { include: { refunds: true } } },
    });
    if (!order?.payment) throw new DomainError('NOT_FOUND', 'Платёж не найден.');
    const paymentId = order.payment.id;
    const scope = `refund:${paymentId}`;
    const requestHash = this.hash({ paymentId, amount: order.payment.amount, reason });
    const replay = await this.claimIdempotency(scope, idempotencyKey, requestHash);
    if (replay !== null) return replay as RefundResponse;
    try {
      const response = await this.executeRefund(user, orderId, paymentId, idempotencyKey, reason);
      return await this.completeIdempotency(scope, idempotencyKey, response);
    } catch (error) {
      await this.releaseIdempotency(scope, idempotencyKey, requestHash);
      throw this.toPublicError(error);
    }
  }

  private async executeRefund(
    user: AuthUser,
    orderId: string,
    paymentId: string,
    idempotencyKey: string,
    reason: string,
  ): Promise<RefundResponse> {
    const refundKey = `refund:${idempotencyKey}`;
    // Фаза A: под блокировкой платежа создаём/принимаем единственную
    // PENDING-запись возврата (включая созданную отменой заказа).
    const claim = await this.prisma.$transaction(async (transaction) => {
      await this.lockPayment(transaction, paymentId);
      const payment = await transaction.payment.findUnique({
        where: { id: paymentId },
        include: { refunds: true },
      });
      if (!payment) throw new DomainError('NOT_FOUND', 'Платёж не найден.');
      const currentOrder = await transaction.order.findUnique({ where: { id: orderId } });
      if (!currentOrder) throw new DomainError('NOT_FOUND', 'Заказ не найден.');

      const own = payment.refunds.find((item) => item.idempotencyKey === refundKey);
      if (own && (own.status === 'SUCCEEDED' || own.status === 'FAILED')) {
        // Повтор после crash между финализацией и записью ответа.
        return { kind: 'finalized' as const, refund: own };
      }
      if (payment.status === 'REFUNDED') throw new DomainError('REFUND_ALREADY_PROCESSED');
      if (!['PAID', 'REFUND_PENDING', 'REFUND_FAILED'].includes(payment.status)) {
        throw new DomainError('INVALID_ORDER_TRANSITION', 'Нельзя вернуть неоплаченный заказ.');
      }
      const pending = payment.refunds.find((item) => item.status === 'PENDING');
      const orderClosed = ['COMPLETED', 'REJECTED', 'CANCELLED'].includes(currentOrder.status);
      if (!orderClosed && !pending) {
        throw new DomainError(
          'INVALID_ORDER_TRANSITION',
          'Возврат возможен только после отмены или завершения заказа.',
        );
      }
      if (own) return { kind: 'claimed' as const, refund: own, payment };
      if (pending) {
        // Возврат уже идёт (другой ключ) либо создан отменой заказа:
        // принимаем существующую запись — provider key стабилен, двойного
        // возврата и REFUND_FAILED-после-успеха не будет.
        return { kind: 'claimed' as const, refund: pending, payment };
      }
      const refund = await transaction.refund.create({
        data: {
          paymentId,
          amount: payment.amount,
          reason,
          status: 'PENDING',
          requestedById: user.id,
          idempotencyKey: refundKey,
        },
      });
      // Помечаем платёж как «возврат в обработке» (conditional, под локом).
      await transaction.payment.updateMany({
        where: { id: paymentId, status: 'PAID' },
        data: { status: 'REFUND_PENDING', version: { increment: 1 } },
      });
      return { kind: 'claimed' as const, refund, payment };
    });

    if (claim.kind === 'finalized') {
      return {
        orderId,
        refundId: claim.refund.id,
        status: claim.refund.status === 'SUCCEEDED' ? 'REFUNDED' : 'REFUND_FAILED',
        providerRef: claim.refund.providerRef,
      };
    }

    // Фаза B: вызов провайдера со стабильным ключом `refund:<refundId>`.
    const { refund, payment } = claim;
    let succeeded = true;
    let providerRef: string | null = null;
    let failure: string | null = null;
    if (payment.transactionRef) {
      try {
        const result = await this.gateway.refundPayment({
          transactionRef: payment.transactionRef.split(':').at(-1) ?? payment.transactionRef,
          amountMinor: refund.amount,
          reason: refund.reason,
          idempotencyKey: `refund:${refund.id}`,
        });
        providerRef = result.refundRef;
        succeeded = result.status === 'SUCCEEDED';
      } catch (error) {
        succeeded = false;
        failure = 'Платёжный сервис не подтвердил возврат.';
        this.logger.warn(
          `Refund provider call failed for payment ${paymentId} refund ${refund.id}: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    }

    // Фаза C: финализация под блокировкой платежа (conditional version).
    return this.prisma.$transaction(async (transaction) => {
      await this.lockPayment(transaction, paymentId);
      const fresh = await transaction.refund.findUnique({ where: { id: refund.id } });
      if (!fresh) throw new DomainError('RESOURCE_CONFLICT', 'Операция возврата конфликтует с текущим состоянием.');
      if (fresh.status === 'SUCCEEDED' || fresh.status === 'FAILED') {
        // Параллельный запрос уже финализировал этот возврат.
        return {
          orderId,
          refundId: fresh.id,
          status: fresh.status === 'SUCCEEDED' ? ('REFUNDED' as const) : ('REFUND_FAILED' as const),
          providerRef: fresh.providerRef,
        };
      }
      // Перечитываем платёж под блокировкой: версия из фазы A могла устареть.
      const currentPayment = await transaction.payment.findUnique({ where: { id: paymentId } });
      if (!currentPayment) throw new DomainError('NOT_FOUND', 'Платёж не найден.');
      if (currentPayment.status === 'REFUNDED') {
        return { orderId, refundId: fresh.id, status: 'REFUNDED' as const, providerRef };
      }
      const finalized = await transaction.refund.updateMany({
        where: { id: fresh.id, status: 'PENDING' },
        data: {
          status: succeeded ? 'SUCCEEDED' : 'FAILED',
          providerRef,
          failureReason: failure,
          processedAt: new Date(),
        },
      });
      if (finalized.count !== 1) throw new DomainError('RESOURCE_CONFLICT');
      const updatedPayment = await transaction.payment.updateMany({
        where: { id: paymentId, version: currentPayment.version },
        data: { status: succeeded ? 'REFUNDED' : 'REFUND_FAILED', version: { increment: 1 } },
      });
      if (updatedPayment.count !== 1) throw new DomainError('RESOURCE_CONFLICT');
      const refundOrder = await transaction.order.findUnique({ where: { id: orderId } });
      await transaction.notification.create({
        data: {
          userId: refundOrder?.customerId ?? user.id,
          orderId,
          channel: 'IN_APP',
          status: 'SENT',
          dedupeKey: `${orderId}:refund:${fresh.id}`,
          title: succeeded ? 'Возврат выполнен' : 'Ошибка возврата',
          body: succeeded
            ? `Средства по заказу ${refundOrder?.number ?? orderId} возвращены.`
            : 'Возврат не выполнен. Администратор должен повторить операцию.',
        },
      });
      await transaction.outboxEvent.create({
        data: {
          aggregateType: 'Order',
          aggregateId: orderId,
          eventType: succeeded ? 'RefundCompleted' : 'RefundFailed',
          payload: { orderId, refundId: fresh.id, status: succeeded ? 'REFUNDED' : 'REFUND_FAILED' },
        },
      });
      return {
        orderId,
        refundId: fresh.id,
        status: succeeded ? ('REFUNDED' as const) : ('REFUND_FAILED' as const),
        providerRef,
      };
    });
  }

  /** Ответ онлайн-оплаты, восстановленный из финализированной попытки. */
  private buildOnlineResponse(
    order: OrderWithPayment,
    attempt: {
      status: string;
      providerRef: string | null;
      errorMessage: string | null;
    },
  ): OnlinePaymentResponse {
    const succeeded = attempt.status === 'SUCCEEDED';
    return {
      orderId: order.id,
      status: order.status,
      paymentStatus: succeeded ? 'PAID' : 'FAILED',
      transactionRef: attempt.providerRef,
      version: order.version,
      message: succeeded ? 'Оплата успешно выполнена.' : attempt.errorMessage ?? 'Оплата не прошла.',
    };
  }

  /**
   * Атомарный claim клиентского ключа идемпотентности.
   * Возвращает сохранённый ответ для replay, либо null (ключ занят нами).
   * Запись без ответа — след crash предыдущего держателя: разрешаем
   * takeover, однократность эффекта гарантируют operationKey и provider key.
   */
  private async claimIdempotency(
    scope: string,
    key: string,
    requestHash: string,
  ): Promise<unknown> {
    try {
      await this.prisma.idempotencyRecord.create({
        data: { scope, key, requestHash, expiresAt: new Date(Date.now() + IDEMPOTENCY_TTL_MS) },
      });
      return null;
    } catch (error) {
      if (!this.isUniqueViolation(error)) throw this.toPublicError(error);
    }
    const existing = await this.prisma.idempotencyRecord.findUnique({
      where: { scope_key: { scope, key } },
    });
    if (!existing) throw new DomainError('RESOURCE_CONFLICT', 'Платёжная операция уже обрабатывается.');
    if (existing.requestHash !== requestHash) {
      throw new DomainError('RESOURCE_CONFLICT', 'Ключ идемпотентности уже использован для другого запроса.');
    }
    if (existing.responseBody !== null) return existing.responseBody as Record<string, unknown>;
    return null;
  }

  /**
   * Фиксирует ответ под ключом (только если записи ещё нет — первый
   * финализатор побеждает) и возвращает сохранённый ответ, чтобы
   * параллельные same-key запросы получили идентичное тело.
   */
  private async completeIdempotency<T>(scope: string, key: string, response: T): Promise<T> {
    await this.prisma.idempotencyRecord.updateMany({
      where: { scope, key, responseStatus: null },
      data: { responseStatus: 200, responseBody: response as Prisma.InputJsonValue },
    });
    const stored = await this.prisma.idempotencyRecord.findUnique({
      where: { scope_key: { scope, key } },
    });
    return (stored?.responseBody as T | null) ?? response;
  }

  /** Освобождает ключ после неуспеха, разрешая клиенту повторить операцию. */
  private async releaseIdempotency(scope: string, key: string, requestHash: string): Promise<void> {
    await this.prisma.idempotencyRecord
      .deleteMany({ where: { scope, key, requestHash, responseStatus: null } })
      .catch(() => undefined);
  }

  /** Блокировка строки платежа на время транзакции (сериализация операций). */
  private async lockPayment(transaction: Prisma.TransactionClient, paymentId: string): Promise<void> {
    await transaction.$queryRaw`SELECT id FROM "payments" WHERE id = ${paymentId}::uuid FOR UPDATE`;
  }

  private async lockAndLoadOrder(
    transaction: Prisma.TransactionClient,
    orderId: string,
  ): Promise<OrderWithPayment> {
    const order = await transaction.order.findUnique({
      where: { id: orderId },
      include: { payment: true, customer: true },
    });
    if (!order?.payment) throw new DomainError('NOT_FOUND', 'Платёж не найден.');
    await this.lockPayment(transaction, order.payment.id);
    // Перечитываем под блокировкой: состояние могло измениться до захвата лока.
    const current = await transaction.order.findUnique({
      where: { id: orderId },
      include: { payment: true, customer: true },
    });
    if (!current?.payment) throw new DomainError('NOT_FOUND', 'Платёж не найден.');
    return current as OrderWithPayment;
  }

  private assertSimulationAllowed(simulateFailure: boolean): void {
    if (simulateFailure && !isDemoSimulationAllowed()) {
      throw new DomainError('ACCESS_DENIED', 'Симуляция отказов недоступна в этом окружении.');
    }
  }

  /** Маскировка внутренних ошибок: клиенту — только доменные коды. */
  private toPublicError(error: unknown): Error {
    if (error instanceof DomainError) return error;
    if (error instanceof PaymentError) {
      if (error.code === 'IDEMPOTENCY_CONFLICT') {
        return new DomainError('RESOURCE_CONFLICT', 'Ключ идемпотентности уже использован для другого запроса.');
      }
      return new DomainError('PAYMENT_FAILED', 'Платёжный сервис временно недоступен. Повторите попытку позже.');
    }
    if (this.isUniqueViolation(error)) {
      return new DomainError('RESOURCE_CONFLICT', 'Операция уже выполняется. Повторите запрос.');
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      this.logger.warn(`Prisma ${error.code} в платёжной операции`);
      return new DomainError('RESOURCE_CONFLICT', 'Операция конфликтует с текущим состоянием. Повторите запрос.');
    }
    // Неизвестные ошибки пробрасываем как есть: глобальный фильтр вернёт
    // generic 500 без внутренних деталей.
    return error instanceof Error ? error : new Error(String(error));
  }

  private isUniqueViolation(error: unknown): boolean {
    return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
  }

  private hash(value: unknown): string {
    return createHash('sha256').update(JSON.stringify(value)).digest('hex');
  }
}
