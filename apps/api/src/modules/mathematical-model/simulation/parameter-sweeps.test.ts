import { describe, expect, it } from 'vitest';
import { MathematicalModelError, SimulationError } from '../errors.js';
import type { PricingContext } from '../types.js';
import { StandardPricingStrategy } from '../pricing/standard-pricing.strategy.js';
import {
  sweepCostByIngredientCount,
  sweepCostByQuantity,
  sweepCostBySizeCoefficient,
  sweepDeliveryByDistance,
  sweepLoadByQueueSize,
} from './parameter-sweeps.js';
import type { WorkstationResource } from '../scheduling/oven-scheduler.js';

const strategy = new StandardPricingStrategy();

const pickupContext: PricingContext = {
  fulfillmentMethod: 'PICKUP',
  delivery: { baseMinor: 19900, perKmRateMinor: 3000, freeThresholdMinor: null },
};

const baseItem = {
  productId: 'pizza-margarita',
  quantity: 1,
  basePriceMinor: 50000,
  sizeCoefficient: 1,
  doughSurchargeMinor: 0,
  addonPricesMinor: [] as readonly number[],
};

const resources: WorkstationResource[] = [
  { id: 'prep-1', kind: 'PREP', capacity: 1, available: true },
  { id: 'oven-1', kind: 'OVEN', capacity: 2, available: true },
  { id: 'quality-1', kind: 'QUALITY', capacity: 1, available: true },
  { id: 'pack-1', kind: 'PACK', capacity: 1, available: true },
];

describe('sweepCostByQuantity', () => {
  it('стоимость линейно растёт от количества', () => {
    const points = sweepCostByQuantity(strategy, baseItem, [1, 2, 3], pickupContext);
    expect(points.map((p) => p.totalMinor)).toEqual([50000, 100000, 150000]);
    expect(points.map((p) => p.parameter)).toEqual([1, 2, 3]);
  });

  it('пустой набор значений → EMPTY_PARAMETER_SWEEP', () => {
    try {
      sweepCostByQuantity(strategy, baseItem, [], pickupContext);
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(SimulationError);
      expect((error as MathematicalModelError).code).toBe('EMPTY_PARAMETER_SWEEP');
    }
  });

  it('невалидные значения количества пробрасывают доменную ошибку', () => {
    expect(() => sweepCostByQuantity(strategy, baseItem, [0], pickupContext)).toThrowError(
      /Количество/,
    );
  });
});

describe('sweepDeliveryByDistance', () => {
  it('доставка растёт линейно от расстояния: base + round(d*rate)', () => {
    const points = sweepDeliveryByDistance(strategy, baseItem, [0, 1, 2, 5], {
      delivery: pickupContext.delivery,
    });
    expect(points.map((p) => p.deliveryMinor)).toEqual([19900, 22900, 25900, 34900]);
  });

  it('порог бесплатной доставки обнуляет всю серию', () => {
    const points = sweepDeliveryByDistance(strategy, baseItem, [0, 5, 10], {
      delivery: { baseMinor: 19900, perKmRateMinor: 3000, freeThresholdMinor: 50000 },
    });
    expect(points.map((p) => p.deliveryMinor)).toEqual([0, 0, 0]);
  });

  it('отрицательное расстояние в серии → INVALID_DISTANCE', () => {
    expect(() =>
      sweepDeliveryByDistance(strategy, baseItem, [1, -1], { delivery: pickupContext.delivery }),
    ).toThrowError(/расстояние/i);
  });
});

describe('sweepLoadByQueueSize', () => {
  const item = { itemId: 'pizza', prepMinutes: 5, bakeMinutes: 10, qualityMinutes: 2, packMinutes: 3 };

  it('загрузка растёт с размером очереди, очередь 0 — пустое расписание', () => {
    const points = sweepLoadByQueueSize(item, resources, [0, 1, 2, 5]);
    expect(points[0]).toMatchObject({ queueSize: 0, makespanMinutes: 0 });
    expect(points[1]!.makespanMinutes).toBe(20);
    const makespans = points.map((p) => p.makespanMinutes);
    for (let i = 1; i < makespans.length; i += 1) {
      expect(makespans[i]!).toBeGreaterThan(makespans[i - 1]!);
    }
  });

  it('недопустимый размер очереди → EMPTY_PARAMETER_SWEEP', () => {
    try {
      sweepLoadByQueueSize(item, resources, [1.5]);
      expect.unreachable();
    } catch (error) {
      expect((error as MathematicalModelError).code).toBe('EMPTY_PARAMETER_SWEEP');
    }
  });
});

describe('sweepCostBySizeCoefficient', () => {
  it('стоимость растёт с коэффициентом размера', () => {
    const points = sweepCostBySizeCoefficient(
      strategy,
      { productId: 'p', quantity: 1, basePriceMinor: 50000, doughSurchargeMinor: 0, addonPricesMinor: [] },
      [0.8, 1, 1.2],
      pickupContext,
    );
    expect(points.map((p) => p.totalMinor)).toEqual([40000, 50000, 60000]);
  });
});

describe('sweepCostByIngredientCount', () => {
  it('стоимость растёт линейно от числа ингредиентов', () => {
    const points = sweepCostByIngredientCount(
      strategy,
      { productId: 'p', quantity: 1, basePriceMinor: 50000, sizeCoefficient: 1, doughSurchargeMinor: 0 },
      [0, 1, 3],
      2500,
      pickupContext,
    );
    expect(points.map((p) => p.totalMinor)).toEqual([50000, 52500, 57500]);
  });

  it('отрицательное число ингредиентов → EMPTY_PARAMETER_SWEEP', () => {
    try {
      sweepCostByIngredientCount(
        strategy,
        { productId: 'p', quantity: 1, basePriceMinor: 1, sizeCoefficient: 1, doughSurchargeMinor: 0 },
        [-1],
        100,
        pickupContext,
      );
      expect.unreachable();
    } catch (error) {
      expect((error as MathematicalModelError).code).toBe('EMPTY_PARAMETER_SWEEP');
    }
  });
});
