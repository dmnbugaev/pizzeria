import {
  addMinorUnits,
  assertMinorUnits,
  multiplyCoefficient,
  multiplyMinorUnits,
} from '@anime-pizza/shared';
import { PricingError } from '../errors.js';
import {
  MAX_ITEM_QUANTITY,
  MIN_ITEM_QUANTITY,
  type PricingCartItem,
  type PricingContext,
  type PricingResult,
  type Promotion,
} from '../types.js';

/**
 * Стратегия ценообразования (паттерн «Стратегия»).
 * Чистая функция от корзины и контекста, без побочных эффектов.
 */
export interface PricingStrategy {
  readonly name: string;
  calculate(cart: readonly PricingCartItem[], context: PricingContext): PricingResult;
}

/** Резолвер стратегий ценообразования по имени. */
export class PricingStrategyResolver {
  private readonly strategies = new Map<string, PricingStrategy>();

  register(strategy: PricingStrategy): this {
    this.strategies.set(strategy.name, strategy);
    return this;
  }

  resolve(name: string): PricingStrategy {
    const strategy = this.strategies.get(name);
    if (!strategy) {
      throw new PricingError(
        'STRATEGY_NOT_FOUND',
        `Стратегия ценообразования «${name}» не зарегистрирована`,
      );
    }
    return strategy;
  }

  names(): readonly string[] {
    return [...this.strategies.keys()];
  }
}

export function validateCart(cart: readonly PricingCartItem[]): void {
  if (cart.length === 0) {
    throw new PricingError('EMPTY_CART', 'Корзина пуста: расчёт стоимости невозможен');
  }
  for (const item of cart) {
    if (
      !Number.isSafeInteger(item.quantity) ||
      item.quantity < MIN_ITEM_QUANTITY ||
      item.quantity > MAX_ITEM_QUANTITY
    ) {
      throw new PricingError(
        'INVALID_QUANTITY',
        `Количество для продукта «${item.productId}» должно быть целым числом от ${MIN_ITEM_QUANTITY} до ${MAX_ITEM_QUANTITY}`,
      );
    }
    try {
      assertMinorUnits(item.basePriceMinor, 'basePriceMinor');
      assertMinorUnits(item.doughSurchargeMinor, 'doughSurchargeMinor');
      for (const addon of item.addonPricesMinor) {
        assertMinorUnits(addon, 'addonPriceMinor');
      }
    } catch {
      throw new PricingError(
        'INVALID_PRICE',
        `Цены продукта «${item.productId}» должны быть неотрицательными целыми копейками`,
      );
    }
    if (!Number.isFinite(item.sizeCoefficient) || item.sizeCoefficient <= 0) {
      throw new PricingError(
        'INVALID_COEFFICIENT',
        `Коэффициент размера продукта «${item.productId}» должен быть положительным конечным числом`,
      );
    }
  }
}

export function validateContext(context: PricingContext): void {
  if (context.fulfillmentMethod === 'DELIVERY') {
    const d = context.distanceKm;
    if (d === undefined || !Number.isFinite(d) || d < 0) {
      throw new PricingError(
        'INVALID_DISTANCE',
        'Для доставки требуется неотрицательное конечное расстояние в километрах',
      );
    }
  }
  assertMinorUnitsOrThrow(context.delivery.baseMinor, 'базовая стоимость доставки');
  assertMinorUnitsOrThrow(context.delivery.perKmRateMinor, 'ставка доставки за километр');
  if (context.delivery.freeThresholdMinor !== null) {
    assertMinorUnitsOrThrow(context.delivery.freeThresholdMinor, 'порог бесплатной доставки');
  }
}

function assertMinorUnitsOrThrow(value: number, label: string): void {
  try {
    assertMinorUnits(value);
  } catch {
    throw new PricingError('INVALID_PRICE', `Некорректное значение: ${label}`);
  }
}

/** U = B * K + D + sum(A) — цена единицы продукта, копейки. */
export function unitPriceMinor(item: PricingCartItem): number {
  const base = multiplyCoefficient(item.basePriceMinor, item.sizeCoefficient);
  return addMinorUnits(base, item.doughSurchargeMinor, ...item.addonPricesMinor);
}

/** P = q * U — стоимость позиции, копейки. */
export function linePriceMinor(item: PricingCartItem): number {
  return multiplyMinorUnits(unitPriceMinor(item), item.quantity);
}

/** C = sum(P) — сумма корзины до скидок, копейки. */
export function cartSubtotalMinor(cart: readonly PricingCartItem[]): number {
  return addMinorUnits(...cart.map((item) => linePriceMinor(item)));
}

/**
 * Стоимость доставки: base + round(d * rate), либо 0 для самовывоза
 * и либо 0 при достижении порога бесплатной доставки (по сумме ПОСЛЕ скидок).
 */
export function deliveryCostMinor(
  context: PricingContext,
  payableAfterDiscountMinor: number,
  assumptions: string[],
): number {
  if (context.fulfillmentMethod === 'PICKUP') {
    assumptions.push('Самовывоз: стоимость доставки не применяется');
    return 0;
  }
  const { freeThresholdMinor, baseMinor, perKmRateMinor } = context.delivery;
  if (freeThresholdMinor !== null && payableAfterDiscountMinor >= freeThresholdMinor) {
    assumptions.push(
      `Сумма после скидок ${payableAfterDiscountMinor} коп. достигла порога бесплатной доставки ${freeThresholdMinor} коп.`,
    );
    return 0;
  }
  const distanceKm = context.distanceKm ?? 0;
  return addMinorUnits(baseMinor, Math.round(distanceKm * perKmRateMinor));
}

export function buildPromotionInputs(
  promotions: readonly Promotion[],
): Record<string, unknown>[] {
  return promotions.map((promotion) => ({ ...promotion }));
}
