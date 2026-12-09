import { describe, expect, it } from 'vitest';
import { EstimationError, MathematicalModelError } from '../errors.js';
import {
  DeliveryEstimationStrategy,
  FulfillmentEstimationStrategyResolver,
  PickupEstimationStrategy,
  createDefaultEstimationResolver,
  type EstimationInput,
} from './fulfillment-estimation.js';

const base: EstimationInput = {
  confirmMinutes: 2,
  queueLength: 3,
  perQueueItemMinutes: 4,
  prepareMinutes: 15,
  qualityMinutes: 2,
  packMinutes: 3,
};
// kitchen = 2 + 12 + 15 + 2 + 3 = 34

describe('PickupEstimationStrategy', () => {
  const strategy = new PickupEstimationStrategy();

  it('T = T_confirm + T_queue + T_prepare + T_quality + T_pack, T_fulfillment = 0', () => {
    const result = strategy.estimate(base);
    expect(result.components).toMatchObject({
      confirmMinutes: 2,
      queueMinutes: 12,
      prepareMinutes: 15,
      qualityMinutes: 2,
      packMinutes: 3,
      fulfillmentMinutes: 0,
    });
    expect(result.kitchenMinutes).toBe(34);
    expect(result.totalMinutes).toBe(34);
    expect(result.fulfillmentMinutes).toBe(0);
  });

  it('пустая очередь: T_queue = 0', () => {
    const result = strategy.estimate({ ...base, queueLength: 0 });
    expect(result.totalMinutes).toBe(22);
  });

  it('большая очередь масштабируется линейно', () => {
    const result = strategy.estimate({ ...base, queueLength: 1000 });
    expect(result.components['queueMinutes']).toBe(4000);
    expect(result.totalMinutes).toBe(22 + 4000);
  });

  it('нулевые компоненты: заказ готов мгновенно', () => {
    const result = strategy.estimate({
      confirmMinutes: 0,
      queueLength: 0,
      perQueueItemMinutes: 0,
      prepareMinutes: 0,
      qualityMinutes: 0,
      packMinutes: 0,
    });
    expect(result.totalMinutes).toBe(0);
  });

  it.each([-1, Number.NaN])('отрицательный/нечисловой компонент %s → INVALID_TIME_COMPONENT', (confirmMinutes) => {
    try {
      strategy.estimate({ ...base, confirmMinutes });
      expect.unreachable();
    } catch (error) {
      expect((error as MathematicalModelError).code).toBe('INVALID_TIME_COMPONENT');
    }
  });

  it('дробная длина очереди → INVALID_TIME_COMPONENT', () => {
    try {
      strategy.estimate({ ...base, queueLength: 2.5 });
      expect.unreachable();
    } catch (error) {
      expect((error as MathematicalModelError).code).toBe('INVALID_TIME_COMPONENT');
    }
  });
});

describe('DeliveryEstimationStrategy', () => {
  const strategy = new DeliveryEstimationStrategy();

  const delivery: EstimationInput = {
    ...base,
    distanceKm: 6,
    courierSpeedKmh: 30,
    courierWaitMinutes: 5,
    handoffMinutes: 1,
    customerHandoffMinutes: 2,
  };
  // travel = ceil(60 * 6 / 30) = 12; fulfillment = 5 + 1 + 12 + 2 = 20; total = 34 + 20 = 54

  it('T_fulfillment = courierWait + handoff + ceil(60*d/v) + customerHandoff', () => {
    const result = strategy.estimate(delivery);
    expect(result.components['travelMinutes']).toBe(12);
    expect(result.fulfillmentMinutes).toBe(20);
    expect(result.totalMinutes).toBe(54);
    expect(result.kitchenMinutes).toBe(34);
  });

  it('время в пути округляется вверх до целых минут', () => {
    const result = strategy.estimate({ ...delivery, distanceKm: 1, courierSpeedKmh: 40 });
    expect(result.components['travelMinutes']).toBe(2); // ceil(1.5)
  });

  it('нулевое расстояние: время в пути 0, фиксируется допущение', () => {
    const result = strategy.estimate({ ...delivery, distanceKm: 0 });
    expect(result.components['travelMinutes']).toBe(0);
    expect(result.fulfillmentMinutes).toBe(8);
    expect(result.assumptions.join(' ')).toContain('Расстояние 0 км');
  });

  it.each([-1, Number.NaN])('некорректное расстояние %s → INVALID_DISTANCE', (distanceKm) => {
    try {
      strategy.estimate({ ...delivery, distanceKm });
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(EstimationError);
      expect((error as MathematicalModelError).code).toBe('INVALID_DISTANCE');
    }
  });

  it('расстояние не передано → INVALID_DISTANCE', () => {
    const withoutDistance: EstimationInput = { ...delivery };
    delete (withoutDistance as { distanceKm?: number }).distanceKm;
    try {
      strategy.estimate(withoutDistance);
      expect.unreachable();
    } catch (error) {
      expect((error as MathematicalModelError).code).toBe('INVALID_DISTANCE');
    }
  });

  it.each([0, -10, Number.NaN, Number.POSITIVE_INFINITY])(
    'скорость %s (v <= 0) → INVALID_SPEED',
    (courierSpeedKmh) => {
      try {
        strategy.estimate({ ...delivery, courierSpeedKmh });
        expect.unreachable();
      } catch (error) {
        expect((error as MathematicalModelError).code).toBe('INVALID_SPEED');
        expect((error as Error).message).toContain('Скорость курьера');
      }
    },
  );

  it('скорость не передана → INVALID_SPEED', () => {
    const withoutSpeed: EstimationInput = { ...delivery };
    delete (withoutSpeed as { courierSpeedKmh?: number }).courierSpeedKmh;
    try {
      strategy.estimate(withoutSpeed);
      expect.unreachable();
    } catch (error) {
      expect((error as MathematicalModelError).code).toBe('INVALID_SPEED');
    }
  });

  it('опциональные компоненты по умолчанию равны 0', () => {
    const result = strategy.estimate({ ...base, distanceKm: 3, courierSpeedKmh: 60 });
    expect(result.fulfillmentMinutes).toBe(3); // только travel
  });

  it('детерминизм: повторный расчёт даёт тот же результат', () => {
    expect(strategy.estimate(delivery)).toEqual(strategy.estimate(delivery));
  });
});

describe('FulfillmentEstimationStrategyResolver', () => {
  it('резолвит стратегии по способу получения', () => {
    const resolver = createDefaultEstimationResolver();
    expect(resolver.resolve('PICKUP')).toBeInstanceOf(PickupEstimationStrategy);
    expect(resolver.resolve('DELIVERY')).toBeInstanceOf(DeliveryEstimationStrategy);
  });

  it('незарегистрированный способ → STRATEGY_NOT_FOUND', () => {
    const resolver = new FulfillmentEstimationStrategyResolver();
    try {
      resolver.resolve('PICKUP');
      expect.unreachable();
    } catch (error) {
      expect((error as MathematicalModelError).code).toBe('STRATEGY_NOT_FOUND');
    }
  });
});
