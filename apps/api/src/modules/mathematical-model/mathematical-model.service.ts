import { Injectable } from '@nestjs/common';
import type { PizzaConfiguration } from '@anime-pizza/contracts';
import { PrismaService } from '../../infrastructure/prisma/prisma.service.js';
import { DomainError } from '../../common/domain-error.js';
import { ProductPricingService } from '../catalog/product-pricing.service.js';
import {
  computeForecastAccuracy,
  createDefaultEstimationResolver,
  MathematicalModelConfigurationRegistry,
  StandardPricingStrategy,
  PromotionalPricingStrategy,
  sweepCostByIngredientCount,
  sweepCostByQuantity,
  sweepCostBySizeCoefficient,
  sweepDeliveryByDistance,
  sweepLoadByQueueSize,
  type EstimationInput,
  type FulfillmentKind,
  type PricingContext,
} from './index.js';

@Injectable()
export class MathematicalModelService {
  private readonly configurationRegistry = MathematicalModelConfigurationRegistry.getInstance();

  constructor(private readonly prisma: PrismaService, private readonly productPricing: ProductPricingService) {}

  async calculatePrice(input: { productId: string; quantity: number; configuration?: PizzaConfiguration | undefined; fulfillmentMethod: FulfillmentKind; distanceKm?: number | undefined; zoneId?: string | undefined }) {
    const snapshot = await this.productPricing.calculate(input.productId, input.quantity, input.configuration);
    const zone = input.fulfillmentMethod === 'DELIVERY'
      ? await this.prisma.deliveryZone.findFirst({ where: input.zoneId ? { id: input.zoneId, isActive: true } : { code: 'CENTER', isActive: true } })
      : null;
    const context: PricingContext = {
      fulfillmentMethod: input.fulfillmentMethod,
      distanceKm: input.distanceKm ?? 0,
      delivery: { baseMinor: zone?.baseFee ?? 0, perKmRateMinor: zone?.perKmRate ?? 0, freeThresholdMinor: zone?.freeDeliveryThreshold ?? null },
    };
    const result = new StandardPricingStrategy().calculate([snapshot.pricingItem], context);
    return { ...result, unitPriceMinor: snapshot.unitPriceMinor, selectedOptions: snapshot.options };
  }

  estimate(input: EstimationInput & { fulfillmentMethod: FulfillmentKind }) {
    return createDefaultEstimationResolver().resolve(input.fulfillmentMethod).estimate(input);
  }

  async simulate(input: { productId: string; quantity: number; configuration?: PizzaConfiguration | undefined; addonPriceMinor?: number | undefined }) {
    const snapshot = await this.productPricing.calculate(input.productId, input.quantity, input.configuration);
    const strategy = new StandardPricingStrategy();
    const context: PricingContext = {
      fulfillmentMethod: 'PICKUP', distanceKm: 0,
      delivery: { baseMinor: 14_900, perKmRateMinor: 4_900, freeThresholdMinor: 200_000 },
    };
    const { quantity, ...itemWithoutQuantity } = snapshot.pricingItem;
    const { sizeCoefficient, ...itemWithoutSize } = snapshot.pricingItem;
    const { addonPricesMinor, ...baseItem } = snapshot.pricingItem;
    const resources = await this.prisma.kitchenResource.findMany({ where: { isActive: true } });
    const schedulingResources = resources.map((resource) => ({
      id: resource.id, kind: resource.type === 'OVEN' ? 'OVEN' as const : 'PREP' as const,
      capacity: resource.capacity, available: resource.isActive,
    }));
    return {
      dataKind: 'SIMULATED_PARAMETER_SWEEP',
      byQuantity: sweepCostByQuantity(strategy, itemWithoutQuantity, [1, 2, 3, 4, 5], context),
      byDistance: sweepDeliveryByDistance(strategy, snapshot.pricingItem, [0, 1, 2, 3, 5, 8, 10], {
        delivery: context.delivery,
      }),
      bySize: sweepCostBySizeCoefficient(strategy, itemWithoutSize, [1, 1.2, 1.4], context),
      byIngredients: sweepCostByIngredientCount(strategy, baseItem, [0, 1, 2, 3, 4, 5], input.addonPriceMinor ?? 12_000, context),
      byKitchenLoad: sweepLoadByQueueSize(
        { itemId: 'pizza', prepMinutes: 7, bakeMinutes: 12, qualityMinutes: 3, packMinutes: 4 },
        [...schedulingResources, { id: 'quality-demo', kind: 'QUALITY', capacity: 1, available: true }, { id: 'pack-demo', kind: 'PACK', capacity: 1, available: true }],
        [0, 1, 2, 3, 5, 8, 10],
      ),
    };
  }

  async dashboardCalculation(input: {
    items: Array<{ productId: string; quantity: number; basePriceMinor: number; sizeCoefficient: number; doughSurchargeMinor: number; addonPricesMinor: number[] }>;
    fulfillmentMethod: FulfillmentKind; distanceKm: number; promotionPercent: number;
    deliveryBaseMinor: number; perKmRateMinor: number; freeThresholdMinor: number | null;
  }) {
    const context: PricingContext = {
      fulfillmentMethod: input.fulfillmentMethod, distanceKm: input.distanceKm,
      promotions: input.promotionPercent > 0 ? [{ kind: 'PERCENT', rate: input.promotionPercent / 100 }] : [],
      delivery: { baseMinor: input.deliveryBaseMinor, perKmRateMinor: input.perKmRateMinor, freeThresholdMinor: input.freeThresholdMinor },
    };
    const strategy = input.promotionPercent > 0 ? new PromotionalPricingStrategy() : new StandardPricingStrategy();
    const result = strategy.calculate(input.items, context);
    const first = input.items[0]!;
    const baseChartContext = { ...context, fulfillmentMethod: 'PICKUP' as const, distanceKm: 0 };
    const { quantity, ...withoutQuantity } = first;
    const { sizeCoefficient, ...withoutSize } = first;
    const { addonPricesMinor, ...withoutAddons } = first;
    const resources = await this.prisma.kitchenResource.findMany({ where: { isActive: true }, include: { tasks: { where: { status: { in: ['PENDING', 'IN_PROGRESS'] } } } } });
    const schedulingResources = [
      ...resources.map((resource) => ({ id: resource.id, kind: resource.type === 'OVEN' ? 'OVEN' as const : resource.type === 'PREP_STATION' ? 'PREP' as const : 'PACK' as const, capacity: resource.capacity, available: resource.isActive })),
      { id: 'quality-demo', kind: 'QUALITY' as const, capacity: 1, available: true },
    ];
    const delivery = sweepDeliveryByDistance(strategy, first, [0, 1, 2, 3, 5, 8, 10], { delivery: context.delivery });
    const load = sweepLoadByQueueSize({ itemId: 'pizza', prepMinutes: 7, bakeMinutes: 12, qualityMinutes: 3, packMinutes: 4 }, schedulingResources, [0, 1, 2, 3, 5, 8]);
    const sizes = sweepCostBySizeCoefficient(strategy, withoutSize, [0.8, 1, 1.25], baseChartContext);
    const addons = sweepCostByIngredientCount(strategy, withoutAddons, [0, 1, 2, 3, 4, 5], 7900, baseChartContext);
    const accuracy = await this.accuracy();
    const observations = accuracy.observations.slice(-40);
    return {
      modelVersion: result.breakdown.modelVersion, strategy: result.breakdown.strategy,
      subtotalMinor: result.subtotalMinor, discountMinor: result.discountMinor,
      deliveryMinor: result.deliveryMinor, totalMinor: result.totalMinor,
      intermediateValues: result.breakdown.intermediateValues, assumptions: result.breakdown.assumptions,
      charts: [
        { id: 'cost-structure', title: 'Структура стоимости заказа', formula: 'F = max(0, C − S) + доставка', xLabel: 'Компонент', yLabel: '₽', x: ['Товары', 'Скидка', 'Доставка', 'Итого'], series: [{ name: 'Стоимость', values: [result.subtotalMinor, result.discountMinor, result.deliveryMinor, result.totalMinor].map((value) => value / 100) }] },
        { id: 'delivery-distance', title: 'Зависимость стоимости доставки от расстояния', formula: 'Base + d × R', xLabel: 'км', yLabel: '₽', x: delivery.map((point) => point.distanceKm), series: [{ name: 'Доставка', values: delivery.map((point) => point.deliveryMinor / 100) }] },
        { id: 'kitchen-load', title: 'Зависимость времени выполнения от загрузки кухни', formula: 'Capacity-aware scheduling', xLabel: 'Заказов в очереди', yLabel: 'минуты', x: load.map((point) => point.queueSize), series: [{ name: 'Длительность', values: load.map((point) => point.makespanMinutes) }] },
        { id: 'pizza-size', title: 'Стоимость пиццы в зависимости от размера', formula: 'U = B × K + D + ΣA', xLabel: 'K', yLabel: '₽', x: sizes.map((point) => point.parameter), series: [{ name: 'Цена', values: sizes.map((point) => point.totalMinor / 100) }] },
        { id: 'ingredients', title: 'Влияние дополнительных ингредиентов на стоимость', formula: 'U = B × K + D + ΣA', xLabel: 'Количество', yLabel: '₽', x: addons.map((point) => point.parameter), series: [{ name: 'Цена', values: addons.map((point) => point.totalMinor / 100) }] },
        { id: 'forecast-vs-actual', title: 'Прогнозируемое и фактическое время выполнения', formula: 'Исторические наблюдения', xLabel: 'Заказ', yLabel: 'минуты', x: observations.map((item) => item.number), series: [{ name: 'Прогноз', values: observations.map((item) => item.predictedMinutes) }, { name: 'Факт', values: observations.map((item) => item.actualMinutes) }] },
        { id: 'forecast-error', title: 'Динамика ошибки прогнозирования', formula: 'e = факт − прогноз', xLabel: 'Заказ', yLabel: 'минуты', x: observations.map((item) => item.number), series: [{ name: 'Ошибка', values: observations.map((item) => item.actualMinutes - item.predictedMinutes) }] },
        { id: 'resource-load', title: 'Загруженность производственных ресурсов', formula: 'Активные задачи / ёмкость', xLabel: 'Ресурс', yLabel: 'Доля', x: resources.map((resource) => resource.name), series: [{ name: 'Загрузка', values: resources.map((resource) => Math.min(1, resource.tasks.length / resource.capacity)) }] },
      ],
    };
  }

  async parameters() {
    return {
      registry: this.configurationRegistry.getCurrentVersion(),
      versions: await this.prisma.modelVersion.findMany({ where: { isActive: true }, include: { configuration: true }, orderBy: { validFrom: 'desc' } }),
    };
  }

  async accuracy() {
    const orders = await this.prisma.order.findMany({
      where: { status: 'COMPLETED', completedAt: { not: null }, timePredictions: { some: {} } },
      include: { timePredictions: { orderBy: { createdAt: 'desc' }, take: 1 } },
      orderBy: { completedAt: 'asc' }, take: 500,
    });
    const observations = orders.map((order) => {
      const prediction = order.timePredictions[0]!;
      const predicted = prediction.features && typeof prediction.features === 'object' && 'totalMinutes' in prediction.features
        ? Number((prediction.features as any).totalMinutes)
        : Math.round((prediction.predictedDeliveryAt.getTime() - order.placedAt.getTime()) / 60_000);
      const actual = Math.round((order.completedAt!.getTime() - order.placedAt.getTime()) / 60_000);
      return { orderId: order.id, number: order.number, predictedMinutes: predicted, actualMinutes: actual, completedAt: order.completedAt };
    }).filter((item) => Number.isFinite(item.predictedMinutes) && item.predictedMinutes >= 0 && item.actualMinutes >= 0);
    if (!observations.length) return { count: 0, metrics: null, observations: [] };
    const metrics = computeForecastAccuracy(observations.map((item) => ({ forecast: item.predictedMinutes, actual: item.actualMinutes })));
    return {
      count: observations.length,
      metrics,
      observations: observations.map((item, index) => ({
        number: `N-${String(index + 1).padStart(3, '0')}`,
        predictedMinutes: item.predictedMinutes,
        actualMinutes: item.actualMinutes,
        completedAt: item.completedAt,
      })),
    };
  }
}
