import { createHash, randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { CheckoutConfirm, QuoteRequest } from '@anime-pizza/contracts';
import { Prisma } from '@prisma/client';
import { DomainError } from '../../common/domain-error.js';
import { PrismaService } from '../../infrastructure/prisma/prisma.service.js';
import { DeferredPaymentCreator } from '../payments/factory/deferred-payment.creator.js';
import { ProductPricingService, type ProductPriceSnapshot } from '../catalog/product-pricing.service.js';
import {
  DeliveryEstimationStrategy,
  MathematicalModelConfigurationRegistry,
  OvenScheduler,
  PickupEstimationStrategy,
  PromotionalPricingStrategy,
  StandardPricingStrategy,
  type PricingCartItem,
  type PricingContext,
  type Promotion as ModelPromotion,
} from '../mathematical-model/index.js';

interface SupportedAddress { address: string; distanceKm: number }

@Injectable()
export class OrderCheckoutFacade {
  constructor(
    private readonly prisma: PrismaService,
    private readonly productPricing: ProductPricingService,
  ) {}

  async previewQuote(customerId: string, input: QuoteRequest) {
    const calculation = await this.calculate(customerId, input);
    const inputHash = this.hash(input);
    const quote = await this.prisma.checkoutQuote.create({
      data: {
        cartId: input.cartId,
        cartVersion: calculation.cartVersion,
        fulfillmentMethod: input.fulfillmentMethod,
        contactSnapshot: input.contact as object,
        addressSnapshot: (input.deliveryAddress ?? null) as Prisma.InputJsonValue,
        predictionSnapshot: calculation.estimation as object,
        inputHash,
        subtotal: calculation.pricing.subtotalMinor,
        discount: calculation.pricing.discountMinor,
        deliveryFee: calculation.pricing.deliveryMinor,
        total: calculation.pricing.totalMinor,
        pricingSnapshot: JSON.parse(JSON.stringify({
          ...calculation.pricing.breakdown,
          snapshots: calculation.snapshots,
          zoneId: calculation.zone?.id ?? null,
          distanceKm: calculation.distanceKm,
          promotionId: calculation.promotionId,
          schedule: calculation.schedule,
          estimation: calculation.estimation,
        })) as Prisma.InputJsonValue,
        expiresAt: new Date(Date.now() + 10 * 60_000),
      },
    });
    return this.mapQuote(quote, calculation);
  }

  async confirm(customerId: string, input: CheckoutConfirm) {
    const scope = `checkout:${customerId}`;
    const requestHash = this.hash({ quoteId: input.quoteId, paymentMethod: input.paymentMethod });
    const previous = await this.prisma.idempotencyRecord.findUnique({
      where: { scope_key: { scope, key: input.idempotencyKey } },
    });
    if (previous) {
      if (previous.requestHash !== requestHash) throw new DomainError('RESOURCE_CONFLICT', 'Ключ идемпотентности уже использован для другого запроса.');
      if (previous.responseBody) return previous.responseBody;
      throw new DomainError('RESOURCE_CONFLICT', 'Запрос уже обрабатывается. Повторите попытку через секунду.');
    }

    const quote = await this.prisma.checkoutQuote.findFirst({
      where: { id: input.quoteId, cart: { customerId } },
      include: { cart: { include: { items: { include: { product: true, options: true } } } } },
    });
    if (!quote) throw new DomainError('NOT_FOUND', 'Расчёт заказа не найден.');
    if (quote.status !== 'VALID' || quote.expiresAt <= new Date()) {
      throw new DomainError('CART_PRICE_CHANGED', 'Расчёт устарел. Получите новый расчёт заказа.');
    }
    const contact = quote.contactSnapshot as QuoteRequest['contact'];
    const deliveryAddress = quote.addressSnapshot as QuoteRequest['deliveryAddress'];
    const promotionId = (quote.pricingSnapshot as { promotionId?: string }).promotionId;
    const promotion = promotionId ? await this.prisma.promotion.findUnique({ where: { id: promotionId } }) : null;
    const current = await this.calculate(customerId, {
      cartId: quote.cartId,
      cartVersion: quote.cartVersion,
      fulfillmentMethod: quote.fulfillmentMethod,
      contact,
      deliveryAddress,
      promotionCode: promotion?.code,
    } as QuoteRequest);
    if (current.pricing.totalMinor !== quote.total || current.cartVersion !== quote.cartVersion) {
      await this.prisma.checkoutQuote.update({ where: { id: quote.id }, data: { status: 'EXPIRED' } });
      throw new DomainError('CART_PRICE_CHANGED');
    }

    const response = await this.prisma.$transaction(async (transaction) => {
      await transaction.idempotencyRecord.create({
        data: { scope, key: input.idempotencyKey, requestHash, expiresAt: new Date(Date.now() + 86_400_000) },
      });
      const lockedQuote = await transaction.checkoutQuote.findUnique({ where: { id: quote.id }, include: { cart: { include: { items: true } } } });
      if (!lockedQuote || lockedQuote.status !== 'VALID') throw new DomainError('RESOURCE_CONFLICT');
      const cartUpdate = await transaction.cart.updateMany({
        where: { id: quote.cartId, version: quote.cartVersion, status: 'ACTIVE' },
        data: { status: 'CHECKED_OUT', version: { increment: 1 } },
      });
      if (cartUpdate.count !== 1) throw new DomainError('RESOURCE_CONFLICT');
      await transaction.checkoutQuote.update({ where: { id: quote.id }, data: { status: 'CONSUMED' } });

      const status = input.paymentMethod === 'ONLINE' ? 'PENDING_PAYMENT' : 'PENDING_CONFIRMATION';
      const order = await transaction.order.create({
        data: {
          number: `AP-${Date.now().toString(36).toUpperCase()}-${randomBytes(2).toString('hex').toUpperCase()}`,
          customerId,
          cartId: quote.cartId,
          quoteId: quote.id,
          fulfillmentMethod: quote.fulfillmentMethod,
          paymentMethod: input.paymentMethod,
          status,
          subtotal: quote.subtotal,
          discount: quote.discount,
          deliveryFee: quote.deliveryFee,
          total: quote.total,
          customerNameSnapshot: contact.customerName,
          customerPhoneSnapshot: contact.phone,
          placedAt: new Date(),
          items: {
            create: current.snapshots.map((snapshot) => {
              const item = quote.cart.items.find((candidate) => candidate.id === snapshot.cartItemId);
              if (!item) throw new DomainError('RESOURCE_CONFLICT');
              return {
                productId: item.productId,
                skuSnapshot: item.product.sku,
                nameSnapshot: item.product.name,
                kindSnapshot: item.product.kind,
                sizeNameSnapshot: item.pizzaSizeId,
                doughNameSnapshot: item.doughTypeId,
                quantity: item.quantity,
                unitPrice: snapshot.unitPriceMinor,
                total: snapshot.unitPriceMinor * item.quantity,
                ingredients: {
                  create: snapshot.options.map((option) => ({
                    ingredientId: option.ingredientId,
                    nameSnapshot: option.ingredientId,
                    action: option.action,
                    unitPrice: option.unitPrice,
                    total: option.unitPrice,
                  })),
                },
              };
            }),
          },
          payment: {
            create: {
              amount: quote.total,
              status: input.paymentMethod === 'ONLINE' ? 'PENDING' : 'DEFERRED',
              provider: 'DEMO',
              idempotencyKey: input.idempotencyKey,
            },
          },
          calculationSnapshot: {
            create: {
              subtotal: quote.subtotal,
              discount: quote.discount,
              deliveryFee: quote.deliveryFee,
              total: quote.total,
              input: current.snapshots as object,
              output: current.pricing as object,
            },
          },
          timePredictions: {
            create: {
              predictedPrepMinutes: current.estimation.kitchenMinutes,
              predictedDeliveryMinutes: current.estimation.fulfillmentMinutes,
              predictedReadyAt: new Date(Date.now() + current.estimation.kitchenMinutes * 60_000),
              predictedDeliveryAt: new Date(Date.now() + current.estimation.totalMinutes * 60_000),
              features: current.estimation as object,
            },
          },
          statusHistory: { create: [
            { fromStatus: null, toStatus: 'CREATED', changedById: customerId },
            { fromStatus: 'CREATED', toStatus: status, changedById: customerId },
          ] },
        },
        include: { items: { include: { ingredients: true } }, payment: true, statusHistory: true },
      });
      if (input.paymentMethod === 'ON_RECEIPT') {
        await new DeferredPaymentCreator().initialize({
          paymentId: order.payment!.id,
          orderId: order.id,
          amountMinor: order.total,
          currency: 'RUB',
          description: `Отложенная оплата заказа ${order.number}`,
          idempotencyKey: input.idempotencyKey,
        });
      }
      const snapshot = current.pricing.breakdown.inputs;
      const zoneId = (quote.pricingSnapshot as any).zoneId as string | undefined;
      if (quote.fulfillmentMethod === 'DELIVERY' && deliveryAddress && zoneId) {
        const address = await transaction.deliveryAddress.create({
          data: {
            userId: customerId, zoneId, label: 'Адрес доставки', street: deliveryAddress.address,
            building: '—', apartment: deliveryAddress.apartment ?? null, entrance: deliveryAddress.entrance ?? null,
            comment: deliveryAddress.comment ?? null,
          },
        });
        await transaction.delivery.create({
          data: {
            orderId: order.id, addressId: address.id, zoneId, fee: quote.deliveryFee,
            addressSnapshot: deliveryAddress.address,
            recipientNameSnapshot: contact.customerName,
            recipientPhoneSnapshot: contact.phone,
            estimatedAt: new Date(Date.now() + current.estimation.totalMinutes * 60_000),
          },
        });
      }
      const outbox = await transaction.outboxEvent.create({
        data: {
          aggregateType: 'Order', aggregateId: order.id,
          eventType: input.paymentMethod === 'ONLINE' ? 'OrderCreated' : 'OrderPendingConfirmation',
          payload: { orderId: order.id, status, total: order.total, version: order.version },
        },
      });
      await transaction.notification.create({ data: {
        userId: customerId, orderId: order.id, channel: 'IN_APP',
        dedupeKey: `order:${order.id}:ORDER_PLACED:${outbox.id}`,
        title: 'Заказ оформлен',
        body: input.paymentMethod === 'ONLINE' ? 'Заказ создан. Перейдите к оплате.' : 'Заказ создан и ожидает подтверждения.',
        status: 'SENT',
      } });
      const result = { ...order, orderId: order.id, paymentUrl: input.paymentMethod === 'ONLINE' ? `/orders/${order.id}?pay=1` : null, snapshot };
      await transaction.idempotencyRecord.update({
        where: { scope_key: { scope, key: input.idempotencyKey } },
        data: { responseStatus: 201, responseBody: result as object },
      });
      return result;
    });
    return response;
  }

  async validateAddress(address: string) {
    const result = await this.resolveZone(address);
    return {
      supported: result !== null,
      zone: result ? { id: result.zone.id, name: result.zone.name } : null,
      distanceKm: result?.distanceKm ?? null,
      message: result ? 'Адрес находится в зоне доставки.' : 'По этому адресу доставка недоступна. Выберите самовывоз или другой адрес.',
    };
  }

  private async calculate(customerId: string, input: QuoteRequest) {
    const cart = await this.prisma.cart.findFirst({
      where: { id: input.cartId, customerId, status: 'ACTIVE' },
      include: { items: { include: { product: true, options: true } } },
    });
    if (!cart || cart.items.length === 0) throw new DomainError('NOT_FOUND', 'Корзина пуста или не найдена.');
    const zoneResult = input.fulfillmentMethod === 'DELIVERY'
      ? await this.resolveZone(input.deliveryAddress?.address)
      : null;
    if (input.fulfillmentMethod === 'DELIVERY' && !zoneResult) {
      throw new DomainError('DELIVERY_ZONE_UNAVAILABLE');
    }
    const snapshots: ProductPriceSnapshot[] = [];
    for (const item of cart.items) {
      snapshots.push({
        ...await this.productPricing.calculate(item.productId, item.quantity, item.product.kind === 'PIZZA' ? {
        sizeId: item.pizzaSizeId ?? '', doughId: item.doughTypeId ?? '',
        extraIngredientIds: item.options.filter((option) => option.action === 'EXTRA').map((option) => option.ingredientId),
        removedIngredientIds: item.options.filter((option) => option.action === 'REMOVED').map((option) => option.ingredientId),
        sauceIds: [],
        } : undefined),
        cartItemId: item.id,
      });
    }
    let promotionId: string | null = null;
    let freeDeliveryPromotion = false;
    const promotions: ModelPromotion[] = [];
    if (input.promotionCode) {
      const promotion = await this.prisma.promotion.findFirst({
        where: { code: input.promotionCode, isActive: true, startsAt: { lte: new Date() }, endsAt: { gte: new Date() } },
        include: { pricingRules: true },
      });
      if (!promotion) throw new DomainError('VALIDATION_FAILED', 'Промокод недействителен или истёк.');
      promotionId = promotion.id;
      const cartSubtotal = snapshots.reduce((sum, snapshot) => sum + snapshot.unitPriceMinor * snapshot.pricingItem.quantity, 0);
      if (promotion.pricingRules.some((rule) => cartSubtotal < rule.minOrderAmount)) {
        const minimum = Math.max(...promotion.pricingRules.map((rule) => rule.minOrderAmount));
        throw new DomainError('VALIDATION_FAILED', `Промокод действует при сумме товаров от ${Math.ceil(minimum / 100)} ₽.`);
      }
      if (promotion.kind === 'FREE_DELIVERY') freeDeliveryPromotion = true;
      if (promotion.kind === 'PERCENTAGE') promotions.push({ kind: 'PERCENT', rate: promotion.value / 10_000 });
      if (promotion.kind === 'FIXED_AMOUNT') promotions.push({ kind: 'FIXED', amountMinor: promotion.value });
    }
    const zone = zoneResult?.zone;
    const context: PricingContext = {
      fulfillmentMethod: input.fulfillmentMethod,
      distanceKm: zoneResult?.distanceKm ?? 0,
      promotions,
      delivery: {
        baseMinor: zone?.baseFee ?? 0,
        perKmRateMinor: zone?.perKmRate ?? 0,
        freeThresholdMinor: freeDeliveryPromotion ? 0 : zone?.freeDeliveryThreshold ?? null,
      },
    };
    const pricingItems: PricingCartItem[] = snapshots.map((snapshot) => snapshot.pricingItem);
    const pricing = promotions.length
      ? new PromotionalPricingStrategy().calculate(pricingItems, context)
      : new StandardPricingStrategy().calculate(pricingItems, context);
    const { schedule, estimation } = await this.estimate(snapshots, input.fulfillmentMethod, zoneResult?.distanceKm ?? 0);
    return {
      cartVersion: cart.version, snapshots, pricing, schedule, estimation,
      zone, distanceKm: zoneResult?.distanceKm ?? 0, promotionId,
    };
  }

  private async estimate(snapshots: ProductPriceSnapshot[], method: 'PICKUP' | 'DELIVERY', distanceKm: number) {
    const [resources, activeTasks, activeModelVersion] = await Promise.all([
      this.prisma.kitchenResource.findMany({ where: { isActive: true } }),
      this.prisma.kitchenTask.findMany({ where: { status: { in: ['PENDING', 'IN_PROGRESS'] } } }),
      this.prisma.modelVersion.findFirst({
        where: { isActive: true, configuration: { code: 'order-time' } },
        orderBy: { version: 'desc' },
      }),
    ]);
    const registryCoefficients = MathematicalModelConfigurationRegistry.getInstance().getCurrentVersion().coefficients;
    const parameters = {
      ...registryCoefficients,
      ...(activeModelVersion?.parameters && typeof activeModelVersion.parameters === 'object' && !Array.isArray(activeModelVersion.parameters) ? activeModelVersion.parameters : {}),
    } as Record<string, unknown>;
    const coefficient = (key: string): number => {
      const value = Number(parameters[key]);
      if (!Number.isFinite(value) || value < 0) throw new DomainError('VALIDATION_FAILED', `Некорректный параметр модели: ${key}.`);
      return value;
    };
    const items = snapshots.filter((snapshot) => snapshot.pricingItem.sizeCoefficient !== 1 || snapshot.sizeId).flatMap((snapshot) =>
      Array.from({ length: snapshot.pricingItem.quantity }, (_, index) => ({
        itemId: `${snapshot.productId}:${index}`, prepMinutes: coefficient('prepMinutes'), bakeMinutes: coefficient('bakeMinutes'), qualityMinutes: 0, packMinutes: 0,
      })),
    );
    const schedule = new OvenScheduler().schedule(
      items.length ? items : [{ itemId: 'handoff', prepMinutes: 2, bakeMinutes: 0, qualityMinutes: 0, packMinutes: 0 }],
      resources.map((resource) => ({
        id: resource.id,
        kind: resource.type === 'OVEN' ? 'OVEN' as const : 'PREP' as const,
        capacity: resource.capacity,
        available: resource.isActive,
      })),
      activeTasks.filter((task) => task.resourceId).map((task) => ({
        resourceId: task.resourceId as string, startMinute: 0,
        endMinute: Math.max(1, Math.ceil(((task.startedAt?.getTime() ?? Date.now()) + 18 * 60_000 - Date.now()) / 60_000)),
      })),
    );
    const common = {
      confirmMinutes: coefficient('confirmMinutes'), queueLength: activeTasks.length, perQueueItemMinutes: coefficient('queueItemMinutes'),
      prepareMinutes: schedule.makespanMinutes, qualityMinutes: coefficient('qualityMinutes'), packMinutes: coefficient('packMinutes'),
    };
    const estimation = method === 'PICKUP'
      ? new PickupEstimationStrategy().estimate(common)
      : new DeliveryEstimationStrategy().estimate({
          ...common, distanceKm, courierSpeedKmh: coefficient('courierSpeedKmh'), courierWaitMinutes: coefficient('courierWaitMinutes'),
          handoffMinutes: coefficient('handoffMinutes'), customerHandoffMinutes: coefficient('customerHandoffMinutes'),
        });
    return { schedule, estimation };
  }

  private async resolveZone(address: string | undefined) {
    if (!address) return null;
    const normalized = address.trim().toLocaleLowerCase('ru-RU').replace(/\s+/g, ' ');
    const zones = await this.prisma.deliveryZone.findMany({ where: { isActive: true } });
    for (const zone of zones) {
      const addresses = (zone.supportedAddresses ?? []) as unknown as SupportedAddress[];
      const matched = addresses.find((candidate) => candidate.address.toLocaleLowerCase('ru-RU') === normalized);
      if (matched && matched.distanceKm <= zone.maxDistanceKm) return { zone, distanceKm: matched.distanceKm };
    }
    return null;
  }

  private mapQuote(quote: any, calculation: any) {
    return {
      id: quote.id, cartId: quote.cartId, cartVersion: quote.cartVersion,
      fulfillmentMethod: quote.fulfillmentMethod,
      calculation: {
        subtotal: { amountMinor: quote.subtotal, currency: 'RUB' },
        discount: { amountMinor: quote.discount, currency: 'RUB' },
        deliveryCost: { amountMinor: quote.deliveryFee, currency: 'RUB' },
        total: { amountMinor: quote.total, currency: 'RUB' },
        strategy: calculation.pricing.breakdown.strategy,
        modelVersion: calculation.pricing.breakdown.modelVersion,
        inputs: calculation.pricing.breakdown.inputs,
        intermediateValues: calculation.pricing.breakdown.intermediateValues,
        assumptions: calculation.pricing.breakdown.assumptions,
      },
      predictedPreparationMinutes: calculation.estimation.kitchenMinutes,
      predictedDeliveryMinutes: quote.fulfillmentMethod === 'DELIVERY' ? calculation.estimation.fulfillmentMinutes : null,
      predictedCompletionAt: new Date(Date.now() + calculation.estimation.totalMinutes * 60_000).toISOString(),
      estimationStrategy: calculation.estimation.strategy,
      createdAt: quote.createdAt.toISOString(), expiresAt: quote.expiresAt.toISOString(),
      supportedAddress: calculation.zone ? (calculation.zone.supportedAddresses as SupportedAddress[]).map((item) => item.address) : [],
    };
  }

  private hash(value: unknown): string {
    return createHash('sha256').update(JSON.stringify(value)).digest('hex');
  }
}
