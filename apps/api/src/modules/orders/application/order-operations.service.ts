import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { AuthUser } from '@anime-pizza/contracts';
import type { OrderAction, OrderCommand, OrderCommandHandler } from '../domain/index.js';
import {
  AssignCourier, CancelOrder, CompleteDelivery, ConfirmOrder, ConfirmPickup,
  InitiateRefund, MarkOrderReady, OrderCommandDispatcher, RecordQualityCheck,
  RejectOrder, StartCooking,
} from '../domain/index.js';
import { OrderManagementProxy } from './order-management.proxy.js';
import { RealOrderManagementService } from './real-order-management.service.js';
import { PrismaOrderManagementRepository } from './prisma-order-management.repository.js';
import { DeliveryOrderFactory, PickupOrderFactory } from '../../fulfillment/domain/fulfillment.factory.js';
import type { FulfillmentContext, FulfillmentEstimator } from '../../fulfillment/domain/fulfillment.types.js';
import { DeliveryEstimationStrategy, PickupEstimationStrategy } from '../../mathematical-model/index.js';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { DomainError } from '../../../common/domain-error.js';

class ModelEstimator implements FulfillmentEstimator {
  readonly strategyKey: string;
  constructor(private readonly strategy: PickupEstimationStrategy | DeliveryEstimationStrategy) {
    this.strategyKey = strategy.name;
  }
  estimateMinutes(_context: FulfillmentContext): number {
    return this.strategy.estimate({
      confirmMinutes: 0, queueLength: 0, perQueueItemMinutes: 0,
      prepareMinutes: 0, qualityMinutes: 0, packMinutes: 0,
      ...(this.strategy instanceof DeliveryEstimationStrategy ? {
        distanceKm: 0, courierSpeedKmh: 1, courierWaitMinutes: 0,
        handoffMinutes: 0, customerHandoffMinutes: 0,
      } : {}),
    }).totalMinutes;
  }
}

@Injectable()
export class OrderOperationsService {
  private readonly proxy: OrderManagementProxy;
  private readonly dispatcher: OrderCommandDispatcher;

  constructor(repository: PrismaOrderManagementRepository, private readonly prisma: PrismaService) {
    this.proxy = new OrderManagementProxy(new RealOrderManagementService(repository), repository);
    const handler: OrderCommandHandler = {
      handle: async (command, context) => ({
        transition: await this.proxy.execute(
          { id: context.actor.id, role: context.actor.roles[0] as AuthUser['role'] },
          command.orderId,
          command.action,
          {
            ...(context.reason !== undefined ? { reason: context.reason } : {}),
            ...(context.metadata !== undefined ? { metadata: { ...context.metadata } } : {}),
          },
          context.expectedVersion,
        ),
      }),
    };
    this.dispatcher = new OrderCommandDispatcher(handler);
  }

  async execute(
    user: AuthUser,
    orderId: string,
    action: OrderAction,
    expectedVersion: number,
    options: { reason?: string | undefined; metadata?: Record<string, string> | undefined } = {},
  ) {
    if (action === 'CONFIRM_PICKUP' || action === 'COMPLETE_DELIVERY') {
      return this.executeFulfillment(user, orderId, action, expectedVersion, options);
    }
    const command = this.createCommand(orderId, action, options);
    if (command) {
      const scope = `order-command:${user.id}`;
      const key = `${orderId}:${action}:${expectedVersion}`;
      const requestHash = createHash('sha256').update(JSON.stringify({
        commandType: command.commandType, orderId, action, expectedVersion,
        reason: options.reason ?? null, metadata: options.metadata ?? {},
      })).digest('hex');
      const previous = await this.prisma.idempotencyRecord.findUnique({ where: { scope_key: { scope, key } } });
      if (previous) {
        if (previous.requestHash !== requestHash) throw new DomainError('RESOURCE_CONFLICT', 'Ключ команды уже использован для другой операции.');
        if (previous.responseBody) return previous.responseBody;
        throw new DomainError('RESOURCE_CONFLICT', 'Команда уже выполняется.');
      }
      const receipt = await this.dispatcher.dispatch(command, {
        actor: { id: user.id, roles: [user.role] }, expectedVersion,
        idempotencyKey: key,
        ...(options.reason !== undefined ? { reason: options.reason } : {}),
        ...(options.metadata !== undefined ? { metadata: options.metadata } : {}),
      });
      await this.prisma.idempotencyRecord.create({ data: {
        scope, key, requestHash, responseStatus: 200, responseBody: receipt as object,
        expiresAt: new Date(Date.now() + 86_400_000),
      } });
      return receipt;
    }
    return this.proxy.execute({ id: user.id, role: user.role }, orderId, action, {
      ...(options.reason !== undefined ? { reason: options.reason } : {}),
      ...(options.metadata !== undefined ? { metadata: options.metadata } : {}),
    }, expectedVersion);
  }

  private async executeFulfillment(
    user: AuthUser,
    orderId: string,
    action: 'CONFIRM_PICKUP' | 'COMPLETE_DELIVERY',
    expectedVersion: number,
    options: { reason?: string | undefined; metadata?: Record<string, string> | undefined },
  ) {
    const snapshot = await this.proxy.getOrder({ id: user.id, role: user.role }, orderId);
    const context: FulfillmentContext = {
      orderId, fulfillmentMethod: snapshot.fulfillmentType, orderStatus: snapshot.status,
      paymentStatus: snapshot.paymentStatus === 'PAID' ? 'PAID' : snapshot.paymentStatus === 'PENDING' ? 'PENDING' : 'DEFERRED',
      expectedVersion, actorId: user.id,
    };
    const factory = snapshot.fulfillmentType === 'PICKUP'
      ? new PickupOrderFactory(new ModelEstimator(new PickupEstimationStrategy()))
      : new DeliveryOrderFactory(new ModelEstimator(new DeliveryEstimationStrategy()));
    const process = factory.createProcess({
      markCompleted: async () => { /* State transition выполняется в COMPLETE ниже. */ },
      notifyCustomer: async () => { /* Notification записывается той же DB-транзакцией Repository. */ },
    });
    await process.advance('VALIDATE', context);
    await process.advance('PAYMENT', context);
    await process.advance('HANDOFF', context);
    await process.advance('COMPLETE', context);
    return this.proxy.execute({ id: user.id, role: user.role }, orderId, action, {
      ...(options.reason !== undefined ? { reason: options.reason } : {}),
      ...(options.metadata !== undefined ? { metadata: options.metadata } : {}),
    }, expectedVersion);
  }

  private createCommand(orderId: string, action: OrderAction, options: { reason?: string | undefined; metadata?: Record<string, string> | undefined }): OrderCommand | null {
    const reason = options.reason ?? 'Операция с заказом';
    if (action === 'CONFIRM') return new ConfirmOrder(orderId);
    if (action === 'REJECT') return new RejectOrder(orderId, reason);
    if (action === 'CANCEL') return new CancelOrder(orderId, reason);
    if (action === 'START_COOKING') return new StartCooking(orderId);
    if (action === 'QUALITY_PASSED' || action === 'QUALITY_FAILED') return new RecordQualityCheck(orderId, action === 'QUALITY_PASSED', options.reason);
    if (action === 'MARK_READY') return new MarkOrderReady(orderId);
    if (action === 'ASSIGN_COURIER' && options.metadata?.courierId) return new AssignCourier(orderId, options.metadata.courierId);
    if (action === 'CONFIRM_PICKUP') return new ConfirmPickup(orderId);
    if (action === 'COMPLETE_DELIVERY') return new CompleteDelivery(orderId);
    if (action === 'INITIATE_REFUND') return new InitiateRefund(orderId, reason);
    return null;
  }
}
