import { describe, expect, it } from 'vitest';
import { MathematicalModelError, PricingError } from '../errors.js';
import type { PricingCartItem, PricingContext, Promotion } from '../types.js';
import { MATHEMATICAL_MODEL_VERSION } from '../types.js';
import {
  PricingStrategyResolver,
  cartSubtotalMinor,
  linePriceMinor,
  unitPriceMinor,
} from './pricing-strategy.js';
import { StandardPricingStrategy } from './standard-pricing.strategy.js';
import { PromotionalPricingStrategy } from './promotional-pricing.strategy.js';

const pizza: PricingCartItem = {
  productId: 'pizza-margarita',
  quantity: 2,
  basePriceMinor: 50000, // 500 ₽
  sizeCoefficient: 1.2,
  doughSurchargeMinor: 5000, // 50 ₽
  addonPricesMinor: [7000, 3000], // 70 ₽ + 30 ₽
};
// U = round(50000 * 1.2) + 5000 + 7000 + 3000 = 60000 + 15000 = 75000
// P = 2 * 75000 = 150000

const pickupContext: PricingContext = {
  fulfillmentMethod: 'PICKUP',
  delivery: { baseMinor: 19900, perKmRateMinor: 3000, freeThresholdMinor: null },
};

const deliveryContext: PricingContext = {
  fulfillmentMethod: 'DELIVERY',
  distanceKm: 5,
  delivery: { baseMinor: 19900, perKmRateMinor: 3000, freeThresholdMinor: null },
};

describe('базовые формулы', () => {
  it('U = B*K + D + sum(A)', () => {
    expect(unitPriceMinor(pizza)).toBe(75000);
  });

  it('U округляет B*K до целых копеек', () => {
    expect(
      unitPriceMinor({ ...pizza, basePriceMinor: 333, sizeCoefficient: 0.5, doughSurchargeMinor: 0, addonPricesMinor: [] }),
    ).toBe(167); // round(166.5) = 167
  });

  it('P = q * U', () => {
    expect(linePriceMinor(pizza)).toBe(150000);
  });

  it('C = sum(P)', () => {
    expect(cartSubtotalMinor([pizza, pizza])).toBe(300000);
  });
});

describe('StandardPricingStrategy', () => {
  const strategy = new StandardPricingStrategy();

  it('самовывоз: F = C, доставка 0', () => {
    const result = strategy.calculate([pizza], pickupContext);
    expect(result.subtotalMinor).toBe(150000);
    expect(result.discountMinor).toBe(0);
    expect(result.deliveryMinor).toBe(0);
    expect(result.totalMinor).toBe(150000);
  });

  it('доставка: delivery = base + round(d * rate)', () => {
    const result = strategy.calculate([pizza], deliveryContext);
    expect(result.deliveryMinor).toBe(19900 + 15000); // 19900 + round(5*3000)
    expect(result.totalMinor).toBe(150000 + 34900);
  });

  it('нулевое расстояние: delivery = base', () => {
    const result = strategy.calculate([pizza], { ...deliveryContext, distanceKm: 0 });
    expect(result.deliveryMinor).toBe(19900);
  });

  it('дробное расстояние округляется до копеек', () => {
    const result = strategy.calculate([pizza], { ...deliveryContext, distanceKm: 0.333 });
    expect(result.deliveryMinor).toBe(19900 + Math.round(0.333 * 3000));
  });

  it('порог бесплатной доставки применяется после скидок', () => {
    const ctx: PricingContext = {
      ...deliveryContext,
      delivery: { ...deliveryContext.delivery, freeThresholdMinor: 150000 },
    };
    const result = strategy.calculate([pizza], ctx);
    expect(result.deliveryMinor).toBe(0);
    expect(result.totalMinor).toBe(150000);
  });

  it('порог не достигнут на 1 копейку — доставка платная', () => {
    const ctx: PricingContext = {
      ...deliveryContext,
      delivery: { ...deliveryContext.delivery, freeThresholdMinor: 150001 },
    };
    expect(strategy.calculate([pizza], ctx).deliveryMinor).toBe(34900);
  });

  it('breakdown содержит modelVersion, strategy, inputs, intermediateValues, assumptions', () => {
    const result = strategy.calculate([pizza], deliveryContext);
    expect(result.breakdown.modelVersion).toBe(MATHEMATICAL_MODEL_VERSION);
    expect(result.breakdown.strategy).toBe('standard');
    expect(result.breakdown.inputs['fulfillmentMethod']).toBe('DELIVERY');
    expect(result.breakdown.intermediateValues['subtotalMinor']).toBe(150000);
    expect(result.breakdown.assumptions.length).toBeGreaterThan(0);
  });

  it('переданные акции игнорируются с фиксацией допущения', () => {
    const result = strategy.calculate([pizza], {
      ...pickupContext,
      promotions: [{ kind: 'PERCENT', rate: 0.5 }],
    });
    expect(result.discountMinor).toBe(0);
    expect(result.breakdown.assumptions.join(' ')).toContain('проигнорированы');
  });

  it('пустая корзина → EMPTY_CART', () => {
    expect(() => strategy.calculate([], pickupContext)).toThrowError(PricingError);
    expect(() => strategy.calculate([], pickupContext)).toThrowError(/пуста/);
    try {
      strategy.calculate([], pickupContext);
      expect.unreachable();
    } catch (error) {
      expect((error as MathematicalModelError).code).toBe('EMPTY_CART');
    }
  });

  it.each([0, -1, 21, 1.5, Number.NaN])('некорректное количество %s → INVALID_QUANTITY', (quantity) => {
    try {
      strategy.calculate([{ ...pizza, quantity }], pickupContext);
      expect.unreachable();
    } catch (error) {
      expect((error as MathematicalModelError).code).toBe('INVALID_QUANTITY');
    }
  });

  it('граничные значения количества 1 и 20 допустимы', () => {
    expect(strategy.calculate([{ ...pizza, quantity: 1 }], pickupContext).totalMinor).toBe(75000);
    expect(strategy.calculate([{ ...pizza, quantity: 20 }], pickupContext).totalMinor).toBe(1500000);
  });

  it.each([
    [{ ...pizza, basePriceMinor: -1 }],
    [{ ...pizza, doughSurchargeMinor: -100 }],
    [{ ...pizza, addonPricesMinor: [-5] }],
    [{ ...pizza, basePriceMinor: 1.5 }],
  ])('отрицательные/дробные цены → INVALID_PRICE', (item) => {
    try {
      strategy.calculate([item], pickupContext);
      expect.unreachable();
    } catch (error) {
      expect((error as MathematicalModelError).code).toBe('INVALID_PRICE');
    }
  });

  it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY])(
    'некорректный коэффициент размера %s → INVALID_COEFFICIENT',
    (sizeCoefficient) => {
      try {
        strategy.calculate([{ ...pizza, sizeCoefficient }], pickupContext);
        expect.unreachable();
      } catch (error) {
        expect((error as MathematicalModelError).code).toBe('INVALID_COEFFICIENT');
      }
    },
  );

  it('доставка без расстояния → INVALID_DISTANCE', () => {
    try {
      strategy.calculate([pizza], { fulfillmentMethod: 'DELIVERY', delivery: pickupContext.delivery });
      expect.unreachable();
    } catch (error) {
      expect((error as MathematicalModelError).code).toBe('INVALID_DISTANCE');
    }
  });

  it('отрицательное расстояние → INVALID_DISTANCE', () => {
    try {
      strategy.calculate([pizza], { ...deliveryContext, distanceKm: -1 });
      expect.unreachable();
    } catch (error) {
      expect((error as MathematicalModelError).code).toBe('INVALID_DISTANCE');
    }
  });

  it('нулевая цена продукта допустима (бесплатная позиция)', () => {
    const free: PricingCartItem = { ...pizza, basePriceMinor: 0, doughSurchargeMinor: 0, addonPricesMinor: [] };
    expect(strategy.calculate([free], pickupContext).totalMinor).toBe(0);
  });

  it('детерминизм: исторический снапшот воспроизводится', () => {
    const first = strategy.calculate([pizza], deliveryContext);
    const second = strategy.calculate([pizza], deliveryContext);
    expect(JSON.parse(JSON.stringify(first))).toEqual(JSON.parse(JSON.stringify(second)));
  });
});

describe('PromotionalPricingStrategy', () => {
  const strategy = new PromotionalPricingStrategy();

  it('без акций совпадает со стандартной стратегией', () => {
    const promo = strategy.calculate([pizza], deliveryContext);
    const standard = new StandardPricingStrategy().calculate([pizza], deliveryContext);
    expect(promo.totalMinor).toBe(standard.totalMinor);
    expect(promo.discountMinor).toBe(0);
  });

  it('PERCENT: скидка в процентах от остатка', () => {
    const promotions: Promotion[] = [{ kind: 'PERCENT', rate: 0.1 }];
    const result = strategy.calculate([pizza], { ...pickupContext, promotions });
    expect(result.discountMinor).toBe(15000); // 10% от 150000
    expect(result.totalMinor).toBe(135000);
  });

  it('FIXED: фиксированная скидка', () => {
    const result = strategy.calculate([pizza], {
      ...pickupContext,
      promotions: [{ kind: 'FIXED', amountMinor: 20000 }],
    });
    expect(result.discountMinor).toBe(20000);
    expect(result.totalMinor).toBe(130000);
  });

  it('скидка >= subtotal: итог ограничен нулём, платится только доставка', () => {
    const result = strategy.calculate([pizza], {
      ...deliveryContext,
      promotions: [{ kind: 'FIXED', amountMinor: 99999999 }],
    });
    expect(result.discountMinor).toBe(150000);
    expect(result.subtotalMinor).toBe(150000);
    expect(result.totalMinor).toBe(result.deliveryMinor);
    expect(result.totalMinor).toBe(34900);
  });

  it('последовательные акции применяются к остатку', () => {
    const result = strategy.calculate([pizza], {
      ...pickupContext,
      promotions: [
        { kind: 'PERCENT', rate: 0.5 }, // 75000
        { kind: 'FIXED', amountMinor: 100000 }, // остаток 75000
      ],
    });
    expect(result.discountMinor).toBe(150000);
    expect(result.totalMinor).toBe(0);
  });

  it('PRODUCT: скидка только на целевой продукт', () => {
    const drink: PricingCartItem = {
      productId: 'drink-cola',
      quantity: 1,
      basePriceMinor: 10000,
      sizeCoefficient: 1,
      doughSurchargeMinor: 0,
      addonPricesMinor: [],
    };
    const result = strategy.calculate([pizza, drink], {
      ...pickupContext,
      promotions: [{ kind: 'PRODUCT', productId: 'drink-cola', rate: 1 }],
    });
    expect(result.discountMinor).toBe(10000);
    expect(result.totalMinor).toBe(150000);
  });

  it('PRODUCT: продукт отсутствует в корзине — скидка 0', () => {
    const result = strategy.calculate([pizza], {
      ...pickupContext,
      promotions: [{ kind: 'PRODUCT', productId: 'unknown', rate: 0.5 }],
    });
    expect(result.discountMinor).toBe(0);
  });

  it('COMBO: скидка при полном наборе продуктов', () => {
    const drink: PricingCartItem = {
      productId: 'drink-cola',
      quantity: 1,
      basePriceMinor: 10000,
      sizeCoefficient: 1,
      doughSurchargeMinor: 0,
      addonPricesMinor: [],
    };
    const combo: Promotion = {
      kind: 'COMBO',
      productIds: ['pizza-margarita', 'drink-cola'],
      amountMinor: 15000,
    };
    const withCombo = strategy.calculate([pizza, drink], { ...pickupContext, promotions: [combo] });
    expect(withCombo.discountMinor).toBe(15000);

    const withoutCombo = strategy.calculate([pizza], { ...pickupContext, promotions: [combo] });
    expect(withoutCombo.discountMinor).toBe(0);
  });

  it('COMBO: пустой список продуктов не даёт скидки', () => {
    const result = strategy.calculate([pizza], {
      ...pickupContext,
      promotions: [{ kind: 'COMBO', productIds: [], amountMinor: 1000 }],
    });
    expect(result.discountMinor).toBe(0);
  });

  it('бесплатная доставка после скидок: порог смотрит на max(0, C - S)', () => {
    const result = strategy.calculate([pizza], {
      ...deliveryContext,
      delivery: { ...deliveryContext.delivery, freeThresholdMinor: 140000 },
      promotions: [{ kind: 'PERCENT', rate: 0.1 }], // 150000 - 15000 = 135000 < 140000
    });
    expect(result.deliveryMinor).toBe(34900);
    expect(result.totalMinor).toBe(135000 + 34900);

    const free = strategy.calculate([pizza], {
      ...deliveryContext,
      delivery: { ...deliveryContext.delivery, freeThresholdMinor: 135000 },
      promotions: [{ kind: 'PERCENT', rate: 0.1 }],
    });
    expect(free.deliveryMinor).toBe(0);
    expect(free.totalMinor).toBe(135000);
  });

  it('неподдерживаемый тип акции → UNSUPPORTED_PROMOTION', () => {
    const bogus = { kind: 'CASHBACK', rate: 0.1 } as unknown as Promotion;
    try {
      strategy.calculate([pizza], { ...pickupContext, promotions: [bogus] });
      expect.unreachable();
    } catch (error) {
      expect((error as MathematicalModelError).code).toBe('UNSUPPORTED_PROMOTION');
    }
  });

  it.each([1.5, -0.1, Number.NaN])('некорректная ставка %s → INVALID_COEFFICIENT', (rate) => {
    try {
      strategy.calculate([pizza], { ...pickupContext, promotions: [{ kind: 'PERCENT', rate }] });
      expect.unreachable();
    } catch (error) {
      expect((error as MathematicalModelError).code).toBe('INVALID_COEFFICIENT');
    }
  });

  it('breakdown фиксирует применённые акции в assumptions и inputs', () => {
    const result = strategy.calculate([pizza], {
      ...pickupContext,
      promotions: [{ kind: 'PERCENT', rate: 0.1 }],
    });
    expect(result.breakdown.strategy).toBe('promotional');
    expect(result.breakdown.assumptions.join(' ')).toContain('Процентная акция');
    expect(Array.isArray(result.breakdown.inputs['promotions'])).toBe(true);
  });
});

describe('PricingStrategyResolver', () => {
  it('резолвит зарегистрированные стратегии по имени', () => {
    const resolver = new PricingStrategyResolver()
      .register(new StandardPricingStrategy())
      .register(new PromotionalPricingStrategy());
    expect(resolver.resolve('standard')).toBeInstanceOf(StandardPricingStrategy);
    expect(resolver.resolve('promotional')).toBeInstanceOf(PromotionalPricingStrategy);
    expect([...resolver.names()].sort()).toEqual(['promotional', 'standard']);
  });

  it('неизвестная стратегия → STRATEGY_NOT_FOUND', () => {
    const resolver = new PricingStrategyResolver();
    try {
      resolver.resolve('unknown');
      expect.unreachable();
    } catch (error) {
      expect((error as MathematicalModelError).code).toBe('STRATEGY_NOT_FOUND');
    }
  });
});
