import { percentageOfMinorUnits } from '@anime-pizza/shared';
import { PricingError } from '../errors.js';
import {
  MATHEMATICAL_MODEL_VERSION,
  type PricingBreakdown,
  type PricingCartItem,
  type PricingContext,
  type PricingResult,
  type Promotion,
} from '../types.js';
import {
  buildPromotionInputs,
  cartSubtotalMinor,
  deliveryCostMinor,
  linePriceMinor,
  validateCart,
  validateContext,
  type PricingStrategy,
} from './pricing-strategy.js';

/**
 * Промо-стратегия: применяет акции последовательно к остатку суммы.
 * S = sum(скидки), F = max(0, C - S) + delivery.
 * Поддерживаются акции PERCENT, FIXED, PRODUCT, COMBO.
 */
export class PromotionalPricingStrategy implements PricingStrategy {
  readonly name = 'promotional';

  calculate(cart: readonly PricingCartItem[], context: PricingContext): PricingResult {
    validateCart(cart);
    validateContext(context);

    const promotions = context.promotions ?? [];
    const assumptions: string[] = [];
    if (promotions.length === 0) {
      assumptions.push('Промоакции не переданы: расчёт совпадает со стандартной стратегией');
    }

    const subtotal = cartSubtotalMinor(cart);
    const lineTotals = new Map<string, number>();
    for (const item of cart) {
      lineTotals.set(
        item.productId,
        (lineTotals.get(item.productId) ?? 0) + linePriceMinor(item),
      );
    }

    let remaining = subtotal;
    let discount = 0;
    for (const promotion of promotions) {
      const applied = this.applyPromotion(promotion, remaining, lineTotals, cart);
      if (applied > 0) {
        assumptions.push(describePromotion(promotion, applied));
      }
      discount += applied;
      remaining -= applied;
    }

    // Инвариант: скидка не может превысить сумму корзины.
    const payable = Math.max(0, subtotal - discount);
    const delivery = deliveryCostMinor(context, payable, assumptions);
    const total = payable + delivery;

    const breakdown: PricingBreakdown = {
      modelVersion: MATHEMATICAL_MODEL_VERSION,
      strategy: this.name,
      inputs: {
        fulfillmentMethod: context.fulfillmentMethod,
        ...(context.distanceKm !== undefined ? { distanceKm: context.distanceKm } : {}),
        items: cart.map((item) => ({ ...item, addonPricesMinor: [...item.addonPricesMinor] })),
        promotions: buildPromotionInputs(promotions),
        delivery: { ...context.delivery },
      },
      intermediateValues: {
        subtotalMinor: subtotal,
        discountMinor: discount,
        payableAfterDiscountMinor: payable,
        deliveryMinor: delivery,
        totalMinor: total,
      },
      assumptions,
    };

    return {
      subtotalMinor: subtotal,
      discountMinor: discount,
      deliveryMinor: delivery,
      totalMinor: total,
      breakdown,
    };
  }

  private applyPromotion(
    promotion: Promotion,
    remainingMinor: number,
    lineTotals: ReadonlyMap<string, number>,
    cart: readonly PricingCartItem[],
  ): number {
    if (remainingMinor <= 0) {
      return 0;
    }
    switch (promotion.kind) {
      case 'PERCENT': {
        assertRate(promotion.rate, 'процентной акции');
        return Math.min(remainingMinor, percentageOfMinorUnits(remainingMinor, promotion.rate));
      }
      case 'FIXED': {
        assertAmount(promotion.amountMinor, 'фиксированной акции');
        return Math.min(remainingMinor, promotion.amountMinor);
      }
      case 'PRODUCT': {
        assertRate(promotion.rate, 'акции на продукт');
        const base = lineTotals.get(promotion.productId) ?? 0;
        if (base === 0) {
          return 0;
        }
        return Math.min(remainingMinor, percentageOfMinorUnits(base, promotion.rate));
      }
      case 'COMBO': {
        assertAmount(promotion.amountMinor, 'комбо-акции');
        const present = new Set(cart.map((item) => item.productId));
        const complete = promotion.productIds.every((id) => present.has(id));
        if (!complete || promotion.productIds.length === 0) {
          return 0;
        }
        return Math.min(remainingMinor, promotion.amountMinor);
      }
      default: {
        const unknown = promotion as { kind: string };
        throw new PricingError(
          'UNSUPPORTED_PROMOTION',
          `Неподдерживаемый тип промоакции: «${unknown.kind}»`,
        );
      }
    }
  }
}

function assertRate(rate: number, label: string): void {
  if (!Number.isFinite(rate) || rate < 0 || rate > 1) {
    throw new PricingError(
      'INVALID_COEFFICIENT',
      `Ставка ${label} должна быть числом от 0 до 1`,
    );
  }
}

function assertAmount(amountMinor: number, label: string): void {
  if (!Number.isSafeInteger(amountMinor) || amountMinor < 0) {
    throw new PricingError(
      'INVALID_PRICE',
      `Сумма ${label} должна быть неотрицательным целым числом копеек`,
    );
  }
}

function describePromotion(promotion: Promotion, appliedMinor: number): string {
  switch (promotion.kind) {
    case 'PERCENT':
      return `Процентная акция ${promotion.rate * 100}%: скидка ${appliedMinor} коп.`;
    case 'FIXED':
      return `Фиксированная акция: скидка ${appliedMinor} коп.`;
    case 'PRODUCT':
      return `Акция на продукт «${promotion.productId}»: скидка ${appliedMinor} коп.`;
    case 'COMBO':
      return `Комбо-акция (${promotion.productIds.join(' + ')}): скидка ${appliedMinor} коп.`;
  }
}
