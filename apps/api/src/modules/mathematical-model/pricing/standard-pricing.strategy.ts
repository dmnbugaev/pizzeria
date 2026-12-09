import {
  MATHEMATICAL_MODEL_VERSION,
  type PricingBreakdown,
  type PricingCartItem,
  type PricingContext,
  type PricingResult,
} from '../types.js';
import {
  cartSubtotalMinor,
  deliveryCostMinor,
  validateCart,
  validateContext,
  type PricingStrategy,
} from './pricing-strategy.js';

/**
 * Стандартная стратегия: скидки не применяются.
 * F = C + delivery, где C = sum(q_i * (B_i * K_i + D_i + sum(A_i))).
 */
export class StandardPricingStrategy implements PricingStrategy {
  readonly name = 'standard';

  calculate(cart: readonly PricingCartItem[], context: PricingContext): PricingResult {
    validateCart(cart);
    validateContext(context);

    const assumptions: string[] = ['Скидки не применяются стандартной стратегией'];
    if ((context.promotions ?? []).length > 0) {
      assumptions.push('Переданные промоакции проигнорированы стандартной стратегией');
    }

    const subtotal = cartSubtotalMinor(cart);
    const discount = 0;
    const payable = subtotal;
    const delivery = deliveryCostMinor(context, payable, assumptions);
    const total = payable + delivery;

    const breakdown: PricingBreakdown = {
      modelVersion: MATHEMATICAL_MODEL_VERSION,
      strategy: this.name,
      inputs: {
        fulfillmentMethod: context.fulfillmentMethod,
        ...(context.distanceKm !== undefined ? { distanceKm: context.distanceKm } : {}),
        items: cart.map((item) => ({ ...item, addonPricesMinor: [...item.addonPricesMinor] })),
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
}
