/**
 * Общие типы математического ядра.
 * Денежные суммы — целые копейки (minor units), см. @anime-pizza/shared.
 */

export const MATHEMATICAL_MODEL_VERSION = '1.0.0' as const;

export const MIN_ITEM_QUANTITY = 1;
export const MAX_ITEM_QUANTITY = 20;

/** Способ получения заказа (зеркалит FulfillmentMethod из контрактов). */
export type FulfillmentKind = 'PICKUP' | 'DELIVERY';

/**
 * Позиция корзины в терминах ценообразующей модели:
 * U = B * K + D + sum(A) — цена единицы,
 * где B — базовая цена, K — коэффициент размера,
 * D — доплата за тесто, A — цены дополнительных ингредиентов.
 */
export interface PricingCartItem {
  readonly productId: string;
  /** q — количество единиц, целое от MIN_ITEM_QUANTITY до MAX_ITEM_QUANTITY. */
  readonly quantity: number;
  /** B — базовая цена продукта, копейки. */
  readonly basePriceMinor: number;
  /** K — коэффициент размера (> 0). */
  readonly sizeCoefficient: number;
  /** D — доплата за вариант теста, копейки. */
  readonly doughSurchargeMinor: number;
  /** A_i — цены дополнительных ингредиентов, копейки. */
  readonly addonPricesMinor: readonly number[];
}

/** Промоакции, применяемые последовательно к остатку суммы. */
export type Promotion =
  | { readonly kind: 'PERCENT'; readonly rate: number }
  | { readonly kind: 'FIXED'; readonly amountMinor: number }
  | { readonly kind: 'PRODUCT'; readonly productId: string; readonly rate: number }
  | { readonly kind: 'COMBO'; readonly productIds: readonly string[]; readonly amountMinor: number };

export type PromotionKind = Promotion['kind'];

/** Параметры расчёта стоимости доставки: delivery = base + d * rate. */
export interface DeliveryPricingConfig {
  /** Базовая стоимость доставки, копейки. */
  readonly baseMinor: number;
  /** Ставка за километр, копейки/км. */
  readonly perKmRateMinor: number;
  /**
   * Порог бесплатной доставки, копейки.
   * Применяется к сумме ПОСЛЕ скидок; null — порог отключён.
   */
  readonly freeThresholdMinor: number | null;
}

export interface PricingContext {
  readonly fulfillmentMethod: FulfillmentKind;
  /** Расстояние доставки в км; обязательно для DELIVERY. */
  readonly distanceKm?: number;
  readonly promotions?: readonly Promotion[];
  readonly delivery: DeliveryPricingConfig;
}

export interface PricingBreakdown {
  readonly modelVersion: string;
  readonly strategy: string;
  readonly inputs: Record<string, unknown>;
  readonly intermediateValues: Record<string, number>;
  readonly assumptions: readonly string[];
}

export interface PricingResult {
  /** C = sum(P_i) — сумма по позициям до скидок, копейки. */
  readonly subtotalMinor: number;
  /** S — суммарная скидка, копейки. */
  readonly discountMinor: number;
  /** Стоимость доставки после применения порога бесплатной доставки. */
  readonly deliveryMinor: number;
  /** F = max(0, C - S) + delivery — итог к оплате, копейки. */
  readonly totalMinor: number;
  readonly breakdown: PricingBreakdown;
}
