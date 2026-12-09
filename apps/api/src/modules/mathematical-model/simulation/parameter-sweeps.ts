import { SimulationError } from '../errors.js';
import type {
  PricingCartItem,
  PricingContext,
  PricingResult,
} from '../types.js';
import type { PricingStrategy } from '../pricing/pricing-strategy.js';
import {
  OvenScheduler,
  type ScheduleResult,
  type SchedulingRequestItem,
  type WorkstationResource,
} from '../scheduling/oven-scheduler.js';

/**
 * Параметрические прогоны (sweeps) для построения графиков:
 * стоимость от количества/размера/ингредиентов, доставка от расстояния,
 * загрузка производства от длины очереди.
 */

export interface CostSweepPoint {
  readonly parameter: number;
  readonly subtotalMinor: number;
  readonly discountMinor: number;
  readonly deliveryMinor: number;
  readonly totalMinor: number;
}

export interface DeliverySweepPoint {
  readonly distanceKm: number;
  readonly deliveryMinor: number;
}

export interface LoadSweepPoint {
  readonly queueSize: number;
  readonly makespanMinutes: number;
  readonly lastItemEndMinute: number;
}

function assertSweepValues(values: readonly number[], label: string): void {
  if (values.length === 0) {
    throw new SimulationError(
      'EMPTY_PARAMETER_SWEEP',
      `Пустой набор значений параметра «${label}»: график построить нельзя`,
    );
  }
  for (const value of values) {
    if (!Number.isFinite(value)) {
      throw new SimulationError(
        'EMPTY_PARAMETER_SWEEP',
        `Значения параметра «${label}» должны быть конечными числами`,
      );
    }
  }
}

function toPoint(parameter: number, result: PricingResult): CostSweepPoint {
  return {
    parameter,
    subtotalMinor: result.subtotalMinor,
    discountMinor: result.discountMinor,
    deliveryMinor: result.deliveryMinor,
    totalMinor: result.totalMinor,
  };
}

/** График «стоимость от количества» для одной позиции. */
export function sweepCostByQuantity(
  strategy: PricingStrategy,
  item: Omit<PricingCartItem, 'quantity'>,
  quantities: readonly number[],
  context: PricingContext,
): readonly CostSweepPoint[] {
  assertSweepValues(quantities, 'quantity');
  return quantities.map((quantity) =>
    toPoint(quantity, strategy.calculate([{ ...item, quantity }], context)),
  );
}

/** График «стоимость доставки от расстояния» при фиксированной сумме после скидок. */
export function sweepDeliveryByDistance(
  strategy: PricingStrategy,
  item: PricingCartItem,
  distancesKm: readonly number[],
  context: Omit<PricingContext, 'distanceKm' | 'fulfillmentMethod'>,
): readonly DeliverySweepPoint[] {
  assertSweepValues(distancesKm, 'distanceKm');
  return distancesKm.map((distanceKm) => {
    const result = strategy.calculate([item], {
      ...context,
      fulfillmentMethod: 'DELIVERY',
      distanceKm,
    });
    return { distanceKm, deliveryMinor: result.deliveryMinor };
  });
}

/** График «загрузка производства от размера очереди». */
export function sweepLoadByQueueSize(
  item: SchedulingRequestItem,
  resources: readonly WorkstationResource[],
  queueSizes: readonly number[],
  startMinute = 0,
): readonly LoadSweepPoint[] {
  assertSweepValues(queueSizes, 'queueSize');
  const scheduler = new OvenScheduler();
  return queueSizes.map((queueSize) => {
    if (!Number.isSafeInteger(queueSize) || queueSize < 0) {
      throw new SimulationError(
        'EMPTY_PARAMETER_SWEEP',
        'Размер очереди должен быть неотрицательным целым числом',
      );
    }
    const items: SchedulingRequestItem[] = Array.from({ length: queueSize }, (_, index) => ({
      ...item,
      itemId: `${item.itemId}#${index}`,
    }));
    const result: ScheduleResult = scheduler.schedule(items, resources, [], startMinute);
    const last = result.items[result.items.length - 1];
    return {
      queueSize,
      makespanMinutes: result.makespanMinutes,
      lastItemEndMinute: last ? last.endMinute : startMinute,
    };
  });
}

/** График «стоимость от коэффициента размера». */
export function sweepCostBySizeCoefficient(
  strategy: PricingStrategy,
  item: Omit<PricingCartItem, 'sizeCoefficient'>,
  coefficients: readonly number[],
  context: PricingContext,
): readonly CostSweepPoint[] {
  assertSweepValues(coefficients, 'sizeCoefficient');
  return coefficients.map((sizeCoefficient) =>
    toPoint(sizeCoefficient, strategy.calculate([{ ...item, sizeCoefficient }], context)),
  );
}

/** График «стоимость от числа дополнительных ингредиентов» (цена ингредиента фиксирована). */
export function sweepCostByIngredientCount(
  strategy: PricingStrategy,
  item: Omit<PricingCartItem, 'addonPricesMinor'>,
  ingredientCounts: readonly number[],
  addonPriceMinor: number,
  context: PricingContext,
): readonly CostSweepPoint[] {
  assertSweepValues(ingredientCounts, 'ingredientCount');
  if (!Number.isSafeInteger(addonPriceMinor) || addonPriceMinor < 0) {
    throw new SimulationError(
      'EMPTY_PARAMETER_SWEEP',
      'Цена ингредиента должна быть неотрицательным целым числом копеек',
    );
  }
  return ingredientCounts.map((count) => {
    if (!Number.isSafeInteger(count) || count < 0) {
      throw new SimulationError(
        'EMPTY_PARAMETER_SWEEP',
        'Число ингредиентов должно быть неотрицательным целым числом',
      );
    }
    const addonPricesMinor = Array.from({ length: count }, () => addonPriceMinor);
    return toPoint(count, strategy.calculate([{ ...item, addonPricesMinor }], context));
  });
}

