import { describe, expect, it } from 'vitest';
import {
  adminOrdersQuerySchema,
  analyticsRangeSchema,
  createDoughTypeSchema,
  createIngredientSchema,
  createProductSchema,
  createPromotionSchema,
  patchModelParametersSchema,
  promotionValueIssue,
  updateDeliveryZoneSchema,
} from './admin-management.schemas.js';

const validProduct = {
  categoryId: '123e4567-e89b-42d3-a456-426614174000',
  sku: 'pizza-margherita',
  name: 'Маргарита',
  description: 'Классическая пицца',
  kind: 'PIZZA' as const,
  basePrice: 49_900,
};

describe('цены в копейках', () => {
  it('целые неотрицательные копейки принимаются', () => {
    expect(createProductSchema.parse(validProduct).basePrice).toBe(49_900);
  });

  it('дробная цена отклоняется с русским сообщением', () => {
    const result = createProductSchema.safeParse({ ...validProduct, basePrice: 499.5 });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]?.message).toContain('копеек');
    }
  });

  it('отрицательная цена отклоняется', () => {
    expect(createProductSchema.safeParse({ ...validProduct, basePrice: -1 }).success).toBe(false);
  });

  it('цена строкой отклоняется (нет неявной коэрсии)', () => {
    expect(createProductSchema.safeParse({ ...validProduct, basePrice: '49900' }).success).toBe(false);
  });

  it('extraPrice ингредиента: дробное значение отклоняется', () => {
    expect(
      createIngredientSchema.safeParse({ sku: 'cheese', name: 'Сыр', extraPrice: 10.1 }).success,
    ).toBe(false);
  });

  it('priceDelta теста: отрицательная скидка допустима, дробь — нет', () => {
    expect(createDoughTypeSchema.safeParse({ code: 'thin', name: 'Тонкое', priceDelta: -5_000 }).success).toBe(true);
    expect(createDoughTypeSchema.safeParse({ code: 'thin', name: 'Тонкое', priceDelta: 0.5 }).success).toBe(false);
  });
});

describe('строгость схем', () => {
  it('неизвестные поля отклоняются (strict)', () => {
    expect(createProductSchema.safeParse({ ...validProduct, hack: true }).success).toBe(false);
  });
});

describe('промоакции', () => {
  const base = {
    code: 'SALE10',
    name: 'Скидка 10%',
    startsAt: '2026-01-01T00:00:00+03:00',
    endsAt: '2026-02-01T00:00:00+03:00',
  };

  it('PERCENTAGE: 1..10000 базисных пунктов', () => {
    expect(createPromotionSchema.safeParse({ ...base, kind: 'PERCENTAGE', value: 1_000 }).success).toBe(true);
    expect(createPromotionSchema.safeParse({ ...base, kind: 'PERCENTAGE', value: 0 }).success).toBe(false);
    expect(createPromotionSchema.safeParse({ ...base, kind: 'PERCENTAGE', value: 10_001 }).success).toBe(false);
  });

  it('FIXED_AMOUNT: положительные копейки', () => {
    expect(createPromotionSchema.safeParse({ ...base, kind: 'FIXED_AMOUNT', value: 10_000 }).success).toBe(true);
    expect(createPromotionSchema.safeParse({ ...base, kind: 'FIXED_AMOUNT', value: 0 }).success).toBe(false);
  });

  it('FREE_DELIVERY: значение строго 0', () => {
    expect(createPromotionSchema.safeParse({ ...base, kind: 'FREE_DELIVERY', value: 0 }).success).toBe(true);
    expect(createPromotionSchema.safeParse({ ...base, kind: 'FREE_DELIVERY', value: 100 }).success).toBe(false);
  });

  it('дата начала должна быть раньше даты окончания', () => {
    expect(
      createPromotionSchema.safeParse({
        ...base,
        kind: 'PERCENTAGE',
        value: 500,
        endsAt: '2025-12-31T00:00:00+03:00',
      }).success,
    ).toBe(false);
  });

  it('promotionValueIssue: чистая функция согласованности kind/value', () => {
    expect(promotionValueIssue('PERCENTAGE', 5_000)).toBeNull();
    expect(promotionValueIssue('PERCENTAGE', 20_000)).toContain('базисных пунктов');
    expect(promotionValueIssue('FIXED_AMOUNT', 0)).toContain('копеек');
    expect(promotionValueIssue('FREE_DELIVERY', 1)).toContain('равно 0');
  });
});

describe('диапазоны дат', () => {
  it('пустой диапазон допустим', () => {
    expect(analyticsRangeSchema.parse({})).toEqual({});
  });

  it('from <= to допустим', () => {
    expect(
      analyticsRangeSchema.safeParse({ from: '2026-01-01T00:00:00Z', to: '2026-01-02T00:00:00Z' }).success,
    ).toBe(true);
  });

  it('from > to отклоняется', () => {
    expect(
      analyticsRangeSchema.safeParse({ from: '2026-01-02T00:00:00Z', to: '2026-01-01T00:00:00Z' }).success,
    ).toBe(false);
  });

  it('невалидная дата отклоняется', () => {
    expect(analyticsRangeSchema.safeParse({ from: 'вчера' }).success).toBe(false);
  });
});

describe('зоны доставки', () => {
  it('частичное обновление: только baseFee', () => {
    expect(updateDeliveryZoneSchema.parse({ baseFee: 19_900 })).toEqual({ baseFee: 19_900 });
  });

  it('freeDeliveryThreshold можно сбросить в null', () => {
    expect(updateDeliveryZoneSchema.parse({ freeDeliveryThreshold: null })).toEqual({ freeDeliveryThreshold: null });
  });

  it('etaMin > etaMax отклоняется', () => {
    expect(updateDeliveryZoneSchema.safeParse({ etaMinMinutes: 60, etaMaxMinutes: 30 }).success).toBe(false);
  });

  it('дробной maxDistanceKm допустим, отрицательный — нет', () => {
    expect(updateDeliveryZoneSchema.safeParse({ maxDistanceKm: 12.5 }).success).toBe(true);
    expect(updateDeliveryZoneSchema.safeParse({ maxDistanceKm: -1 }).success).toBe(false);
  });
});

describe('параметры модели', () => {
  it('плоская запись чисел принимается', () => {
    expect(patchModelParametersSchema.parse({ parameters: { baseMinutes: 10, perItem: 2.5 } })).toEqual({
      parameters: { baseMinutes: 10, perItem: 2.5 },
    });
  });

  it('нечисловые значения отклоняются', () => {
    expect(patchModelParametersSchema.safeParse({ parameters: { base: 'много' } }).success).toBe(false);
  });

  it('NaN/Infinity отклоняются', () => {
    expect(patchModelParametersSchema.safeParse({ parameters: { base: Number.NaN } }).success).toBe(false);
    expect(patchModelParametersSchema.safeParse({ parameters: { base: Number.POSITIVE_INFINITY } }).success).toBe(false);
  });
});

describe('поиск заказов', () => {
  it('значения по умолчанию: page=1, limit=20', () => {
    expect(adminOrdersQuerySchema.parse({})).toMatchObject({ page: 1, limit: 20 });
  });

  it('limit > 100 отклоняется', () => {
    expect(adminOrdersQuerySchema.safeParse({ limit: 101 }).success).toBe(false);
  });

  it('неизвестный статус отклоняется', () => {
    expect(adminOrdersQuerySchema.safeParse({ status: 'UNKNOWN' }).success).toBe(false);
  });

  it('неизвестная сортировка отклоняется', () => {
    expect(adminOrdersQuerySchema.safeParse({ sort: 'random' }).success).toBe(false);
  });

  it('коэрсия строковых page/limit из query', () => {
    expect(adminOrdersQuerySchema.parse({ page: '2', limit: '50' })).toMatchObject({ page: 2, limit: 50 });
  });
});
