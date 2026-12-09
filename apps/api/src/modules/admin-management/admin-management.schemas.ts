import { z } from 'zod';

/** Цена в копейках: строго целое неотрицательное число. */
const kopecks = (label: string) =>
  z
    .number({ invalid_type_error: `${label} должна быть числом.` })
    .int(`${label} должна быть целым числом копеек.`)
    .min(0, `${label} не может быть отрицательной.`);

const slug = (label: string) =>
  z
    .string()
    .trim()
    .min(2, `${label}: минимум 2 символа.`)
    .max(64, `${label}: максимум 64 символа.`)
    .regex(/^[a-z0-9][a-z0-9_-]*$/i, `${label}: только латиница, цифры, дефис и подчёркивание.`);

const isoDateTime = (label: string) =>
  z.string().datetime({ offset: true, message: `${label}: ожидается дата в формате ISO 8601.` });

const expectedVersion = z.number().int().positive('Версия должна быть положительным целым числом.').optional();

// ---------- Каталог ----------

export const productKindSchema = z.enum(['PIZZA', 'DRINK', 'SNACK', 'DESSERT', 'COMBO', 'SAUCE']);

export const createProductSchema = z
  .object({
    categoryId: z.string().uuid('Некорректный идентификатор категории.'),
    sku: slug('Артикул'),
    name: z.string().trim().min(2, 'Название: минимум 2 символа.').max(200),
    description: z.string().trim().min(1, 'Описание обязательно.').max(2000),
    kind: productKindSchema,
    basePrice: kopecks('Цена'),
    imageUrl: z.string().url('Некорректная ссылка на изображение.').max(500).optional(),
    isCustomizable: z.boolean().optional(),
  })
  .strict();

export const updateProductSchema = createProductSchema
  .partial()
  .extend({ isActive: z.boolean().optional(), expectedVersion: expectedVersion })
  .strict();

export const createCategorySchema = z
  .object({
    slug: slug('Слаг'),
    name: z.string().trim().min(2, 'Название: минимум 2 символа.').max(120),
    sortOrder: z.number().int().min(0).optional(),
  })
  .strict();

export const updateCategorySchema = createCategorySchema
  .partial()
  .extend({ isActive: z.boolean().optional() })
  .strict();

export const createIngredientSchema = z
  .object({
    sku: slug('Артикул'),
    name: z.string().trim().min(2, 'Название: минимум 2 символа.').max(120),
    extraPrice: kopecks('Цена добавки'),
    allergens: z.array(z.string().trim().min(1).max(80)).max(50).optional(),
  })
  .strict();

export const updateIngredientSchema = createIngredientSchema
  .partial()
  .extend({ isActive: z.boolean().optional() })
  .strict();

export const createPizzaSizeSchema = z
  .object({
    code: slug('Код'),
    name: z.string().trim().min(2).max(120),
    diameterCm: z.number().int('Диаметр должен быть целым числом.').min(10).max(100),
    priceMultiplierBps: z
      .number()
      .int('Множитель цены должен быть целым числом базисных пунктов.')
      .min(1, 'Множитель цены должен быть положительным.')
      .max(100_000),
    sortOrder: z.number().int().min(0).optional(),
  })
  .strict();

export const updatePizzaSizeSchema = createPizzaSizeSchema
  .partial()
  .extend({ isActive: z.boolean().optional() })
  .strict();

export const createDoughTypeSchema = z
  .object({
    code: slug('Код'),
    name: z.string().trim().min(2).max(120),
    priceDelta: z
      .number({ invalid_type_error: 'Наценка должна быть числом.' })
      .int('Наценка должна быть целым числом копеек.')
      .optional(),
  })
  .strict();

export const updateDoughTypeSchema = createDoughTypeSchema
  .partial()
  .extend({ isActive: z.boolean().optional() })
  .strict();

// ---------- Промоакции ----------

export const promotionKindSchema = z.enum(['PERCENTAGE', 'FIXED_AMOUNT', 'FREE_DELIVERY']);
export type PromotionKindInput = z.infer<typeof promotionKindSchema>;

/** Проверка согласованности вида акции и значения. Возвращает текст ошибки или null. */
export function promotionValueIssue(kind: PromotionKindInput, value: number): string | null {
  if (kind === 'PERCENTAGE' && (value < 1 || value > 10_000)) {
    return 'Для процентной скидки значение должно быть от 1 до 10000 базисных пунктов.';
  }
  if (kind === 'FIXED_AMOUNT' && value < 1) {
    return 'Для фиксированной скидки значение должно быть положительным числом копеек.';
  }
  if (kind === 'FREE_DELIVERY' && value !== 0) {
    return 'Для бесплатной доставки значение должно быть равно 0.';
  }
  return null;
}

export const createPromotionSchema = z
  .object({
    code: slug('Промокод'),
    name: z.string().trim().min(2).max(200),
    kind: promotionKindSchema,
    value: z.number().int('Значение акции должно быть целым числом.').min(0),
    priority: z.number().int().min(0).max(10_000).optional(),
    startsAt: isoDateTime('Дата начала'),
    endsAt: isoDateTime('Дата окончания'),
  })
  .strict()
  .refine((input) => new Date(input.startsAt).getTime() < new Date(input.endsAt).getTime(), {
    message: 'Дата начала акции должна быть раньше даты окончания.',
    path: ['endsAt'],
  })
  .superRefine((input, context) => {
    const issue = promotionValueIssue(input.kind, input.value);
    if (issue) context.addIssue({ code: z.ZodIssueCode.custom, message: issue, path: ['value'] });
  });

export const updatePromotionSchema = z
  .object({
    code: slug('Промокод').optional(),
    name: z.string().trim().min(2).max(200).optional(),
    kind: promotionKindSchema.optional(),
    value: z.number().int('Значение акции должно быть целым числом.').min(0).optional(),
    priority: z.number().int().min(0).max(10_000).optional(),
    startsAt: isoDateTime('Дата начала').optional(),
    endsAt: isoDateTime('Дата окончания').optional(),
    isActive: z.boolean().optional(),
    expectedVersion: expectedVersion,
  })
  .strict();

// ---------- Логистика: кухня, курьеры, зоны доставки ----------

export const kitchenResourceTypeSchema = z.enum(['OVEN', 'PREP_STATION', 'PACKAGING_STATION']);

export const createKitchenResourceSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    type: kitchenResourceTypeSchema,
    capacity: z.number().int('Вместимость должна быть целым числом.').min(1).max(100),
  })
  .strict();

export const updateKitchenResourceSchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    type: kitchenResourceTypeSchema.optional(),
    capacity: z.number().int('Вместимость должна быть целым числом.').min(1).max(100).optional(),
    isActive: z.boolean().optional(),
  })
  .strict();

export const courierAvailabilitySchema = z.object({ isActive: z.boolean() }).strict();

export const updateDeliveryZoneSchema = z
  .object({
    baseFee: kopecks('Базовая стоимость доставки').optional(),
    perKmRate: kopecks('Тариф за километр').optional(),
    maxDistanceKm: z.number().positive('Максимальная дистанция должна быть положительной.').max(100).optional(),
    freeDeliveryThreshold: kopecks('Порог бесплатной доставки').nullable().optional(),
    minOrderAmount: kopecks('Минимальная сумма заказа').optional(),
    etaMinMinutes: z.number().int().min(0).max(600).optional(),
    etaMaxMinutes: z.number().int().min(0).max(600).optional(),
    supportedAddresses: z.array(z.string().trim().min(1).max(300)).max(1000).nullable().optional(),
    isActive: z.boolean().optional(),
  })
  .strict()
  .refine(
    (input) =>
      input.etaMinMinutes === undefined ||
      input.etaMaxMinutes === undefined ||
      input.etaMinMinutes <= input.etaMaxMinutes,
    { message: 'Минимальное время доставки не может быть больше максимального.', path: ['etaMaxMinutes'] },
  );

// ---------- Параметры математической модели ----------

export const patchModelParametersSchema = z
  .object({
    parameters: z.record(
      z
        .number({ invalid_type_error: 'Параметры модели должны быть числами.' })
        .finite('Параметры модели должны быть конечными числами.'),
    ),
    reason: z.string().trim().min(3).max(500).optional(),
  })
  .strict();

// ---------- Аналитика: диапазон дат ----------

export const analyticsRangeSchema = z
  .object({
    from: isoDateTime('Начало периода').optional(),
    to: isoDateTime('Окончание периода').optional(),
  })
  .strict()
  .refine((input) => !input.from || !input.to || new Date(input.from).getTime() <= new Date(input.to).getTime(), {
    message: 'Начало периода должно быть не позже его окончания.',
    path: ['from'],
  });

export type AnalyticsRange = z.infer<typeof analyticsRangeSchema>;

// ---------- Поиск заказов ----------

export const orderStatusSchema = z.enum([
  'CREATED',
  'PENDING_PAYMENT',
  'PAYMENT_FAILED',
  'PENDING_CONFIRMATION',
  'CONFIRMED',
  'COOKING',
  'QUALITY_CHECK',
  'REQUIRES_RESOLUTION',
  'PACKAGING',
  'READY',
  'DELIVERING',
  'COMPLETED',
  'REJECTED',
  'CANCELLED',
]);

export const paymentStatusSchema = z.enum([
  'PENDING',
  'DEFERRED',
  'PROCESSING',
  'PAID',
  'FAILED',
  'REFUND_PENDING',
  'REFUNDED',
  'REFUND_FAILED',
]);

export const adminOrdersQuerySchema = z
  .object({
    search: z.string().trim().min(1).max(120).optional(),
    status: orderStatusSchema.optional(),
    fulfillmentMethod: z.enum(['PICKUP', 'DELIVERY']).optional(),
    paymentStatus: paymentStatusSchema.optional(),
    from: isoDateTime('Начало периода').optional(),
    to: isoDateTime('Окончание периода').optional(),
    sort: z
      .enum(['createdAt_desc', 'createdAt_asc', 'placedAt_desc', 'placedAt_asc', 'total_desc', 'total_asc'])
      .optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict()
  .refine((input) => !input.from || !input.to || new Date(input.from).getTime() <= new Date(input.to).getTime(), {
    message: 'Начало периода должно быть не позже его окончания.',
    path: ['from'],
  });

export const uuidParamSchema = z.string().uuid('Некорректный идентификатор.');

export type CreateProductInput = z.infer<typeof createProductSchema>;
export type UpdateProductInput = z.infer<typeof updateProductSchema>;
export type CreateCategoryInput = z.infer<typeof createCategorySchema>;
export type UpdateCategoryInput = z.infer<typeof updateCategorySchema>;
export type CreateIngredientInput = z.infer<typeof createIngredientSchema>;
export type UpdateIngredientInput = z.infer<typeof updateIngredientSchema>;
export type CreatePizzaSizeInput = z.infer<typeof createPizzaSizeSchema>;
export type UpdatePizzaSizeInput = z.infer<typeof updatePizzaSizeSchema>;
export type CreateDoughTypeInput = z.infer<typeof createDoughTypeSchema>;
export type UpdateDoughTypeInput = z.infer<typeof updateDoughTypeSchema>;
export type CreatePromotionInput = z.infer<typeof createPromotionSchema>;
export type UpdatePromotionInput = z.infer<typeof updatePromotionSchema>;
export type CreateKitchenResourceInput = z.infer<typeof createKitchenResourceSchema>;
export type UpdateKitchenResourceInput = z.infer<typeof updateKitchenResourceSchema>;
export type CourierAvailabilityInput = z.infer<typeof courierAvailabilitySchema>;
export type UpdateDeliveryZoneInput = z.infer<typeof updateDeliveryZoneSchema>;
export type PatchModelParametersInput = z.infer<typeof patchModelParametersSchema>;
export type AdminOrdersQuery = z.infer<typeof adminOrdersQuerySchema>;
