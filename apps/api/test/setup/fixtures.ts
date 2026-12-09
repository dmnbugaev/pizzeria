import './test-env.js';
import { hash } from 'argon2';
import { PrismaClient } from '@prisma/client';

/**
 * Минимальный детерминированный seed для интеграционных тестов.
 * Все идентификаторы фиксированы, повторный запуск идемпотентен (upsert).
 */

export const FIXTURE_PASSWORD = 'Test-Fixture-Pass-2026!';

export const FIX = {
  categoryId: '10000000-0000-4000-8000-000000000001',
  pizzaId: '10000000-0000-4000-8000-000000000010',
  drinkId: '10000000-0000-4000-8000-000000000011',
  sizeMId: '10000000-0000-4000-8000-000000000020',
  sizeLId: '10000000-0000-4000-8000-000000000021',
  doughClassicId: '10000000-0000-4000-8000-000000000030',
  doughThinId: '10000000-0000-4000-8000-000000000031',
  cheeseId: '10000000-0000-4000-8000-000000000040',
  mushroomsId: '10000000-0000-4000-8000-000000000041',
  ovenId: '10000000-0000-4000-8000-000000000050',
  prepStationId: '10000000-0000-4000-8000-000000000051',
  packagingStationId: '10000000-0000-4000-8000-000000000052',
  zoneId: '10000000-0000-4000-8000-000000000060',
  adminId: '10000000-0000-4000-8000-000000000100',
  kitchenId: '10000000-0000-4000-8000-000000000101',
  courierId: '10000000-0000-4000-8000-000000000102',
  courier2Id: '10000000-0000-4000-8000-000000000103',
} as const;

export const FIXTURE_EMAILS = {
  admin: 'it-admin@anime-pizza.test',
  kitchen: 'it-kitchen@anime-pizza.test',
  courier: 'it-courier@anime-pizza.test',
  courier2: 'it-courier2@anime-pizza.test',
} as const;

export const DELIVERY_ADDRESS = 'Тестовая улица, 1';

export const PRICES = {
  pizzaBase: 59_900,
  drinkBase: 15_900,
  cheeseExtra: 5_000,
  mushroomsExtra: 4_000,
  sizeLCoefficientBps: 15_000,
  doughThinDelta: 3_000,
  zoneBaseFee: 10_000,
  zonePerKmRate: 5_000,
  zoneDistanceKm: 2.5,
} as const;

export async function resetDatabase(prisma: PrismaClient | { $executeRawUnsafe(sql: string): Promise<unknown> }): Promise<void> {
  // Полный сброс тестовой БД между файлами/прогонами для детерминизма:
  // демо-платёжный провайдер генерирует последовательные transactionRef,
  // которые коллидируют с записями прошлых прогонов (unique constraint).
  const tables = await (prisma as PrismaClient).$queryRaw<Array<{ tablename: string }>>`
    SELECT tablename FROM pg_tables
    WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'
  `;
  if (tables.length === 0) return;
  const list = tables.map((table) => `"public"."${table.tablename}"`).join(', ');
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${list} RESTART IDENTITY CASCADE`);
}

export async function seedTestData(prisma: PrismaClient): Promise<void> {
  const passwordHash = await hash(FIXTURE_PASSWORD);

  const users: Array<{ id: string; email: string; role: 'ADMIN' | 'KITCHEN' | 'COURIER'; firstName: string }> = [
    { id: FIX.adminId, email: FIXTURE_EMAILS.admin, role: 'ADMIN', firstName: 'Ит' },
    { id: FIX.kitchenId, email: FIXTURE_EMAILS.kitchen, role: 'KITCHEN', firstName: 'Ит' },
    { id: FIX.courierId, email: FIXTURE_EMAILS.courier, role: 'COURIER', firstName: 'Ит' },
    { id: FIX.courier2Id, email: FIXTURE_EMAILS.courier2, role: 'COURIER', firstName: 'Ит2' },
  ];
  for (const user of users) {
    await prisma.user.upsert({
      where: { id: user.id },
      update: { email: user.email, role: user.role, isActive: true, passwordHash },
      create: {
        id: user.id, email: user.email, role: user.role, passwordHash,
        firstName: user.firstName, lastName: 'Тестов', phone: '+79000000000',
      },
    });
  }
  for (const courierId of [FIX.courierId, FIX.courier2Id]) {
    await prisma.courier.upsert({
      where: { userId: courierId },
      update: { isActive: true },
      create: { userId: courierId, vehicle: 'SCOOTER', isActive: true },
    });
  }

  await prisma.productCategory.upsert({
    where: { id: FIX.categoryId },
    update: { isActive: true },
    create: { id: FIX.categoryId, slug: 'it-pizza', name: 'IT Пицца', sortOrder: 1 },
  });

  await prisma.pizzaSize.upsert({
    where: { id: FIX.sizeMId },
    update: { isActive: true },
    create: { id: FIX.sizeMId, code: 'IT_M', name: 'IT 30 см', diameterCm: 30, priceMultiplierBps: 10_000, sortOrder: 1 },
  });
  await prisma.pizzaSize.upsert({
    where: { id: FIX.sizeLId },
    update: { isActive: true },
    create: { id: FIX.sizeLId, code: 'IT_L', name: 'IT 40 см', diameterCm: 40, priceMultiplierBps: PRICES.sizeLCoefficientBps, sortOrder: 2 },
  });
  await prisma.doughType.upsert({
    where: { id: FIX.doughClassicId },
    update: { isActive: true },
    create: { id: FIX.doughClassicId, code: 'it-classic', name: 'IT Классическое', priceDelta: 0 },
  });
  await prisma.doughType.upsert({
    where: { id: FIX.doughThinId },
    update: { isActive: true },
    create: { id: FIX.doughThinId, code: 'it-thin', name: 'IT Тонкое', priceDelta: PRICES.doughThinDelta },
  });

  await prisma.ingredient.upsert({
    where: { id: FIX.cheeseId },
    update: { isActive: true },
    create: { id: FIX.cheeseId, sku: 'IT-CHEESE', name: 'IT Двойной сыр', extraPrice: PRICES.cheeseExtra, allergens: ['MILK'] },
  });
  await prisma.ingredient.upsert({
    where: { id: FIX.mushroomsId },
    update: { isActive: true },
    create: { id: FIX.mushroomsId, sku: 'IT-MUSHROOMS', name: 'IT Шампиньоны', extraPrice: PRICES.mushroomsExtra, allergens: [] },
  });

  await prisma.product.upsert({
    where: { id: FIX.pizzaId },
    update: { isActive: true, basePrice: PRICES.pizzaBase },
    create: {
      id: FIX.pizzaId, categoryId: FIX.categoryId, sku: 'IT-PIZZA-1', name: 'IT Маргарита',
      description: 'Тестовая пицца для интеграционных тестов.', kind: 'PIZZA',
      basePrice: PRICES.pizzaBase, isCustomizable: true,
    },
  });
  await prisma.product.upsert({
    where: { id: FIX.drinkId },
    update: { isActive: true, basePrice: PRICES.drinkBase },
    create: {
      id: FIX.drinkId, categoryId: FIX.categoryId, sku: 'IT-DRINK-1', name: 'IT Лимонад',
      description: 'Тестовый напиток.', kind: 'DRINK', basePrice: PRICES.drinkBase,
    },
  });

  await prisma.productIngredient.upsert({
    where: { productId_ingredientId: { productId: FIX.pizzaId, ingredientId: FIX.cheeseId } },
    update: {},
    create: { productId: FIX.pizzaId, ingredientId: FIX.cheeseId, isDefault: true, isRemovable: false, extraPrice: 0 },
  });
  await prisma.productIngredient.upsert({
    where: { productId_ingredientId: { productId: FIX.pizzaId, ingredientId: FIX.mushroomsId } },
    update: {},
    create: { productId: FIX.pizzaId, ingredientId: FIX.mushroomsId, isDefault: false, isRemovable: true, extraPrice: PRICES.mushroomsExtra },
  });

  await prisma.kitchenResource.upsert({
    where: { id: FIX.ovenId },
    update: { isActive: true },
    create: { id: FIX.ovenId, name: 'IT Печь №1', type: 'OVEN', capacity: 2 },
  });
  await prisma.kitchenResource.upsert({
    where: { id: FIX.prepStationId },
    update: { isActive: true },
    create: { id: FIX.prepStationId, name: 'IT Стол заготовки №1', type: 'PREP_STATION', capacity: 2 },
  });
  await prisma.kitchenResource.upsert({
    where: { id: FIX.packagingStationId },
    update: { isActive: true },
    create: { id: FIX.packagingStationId, name: 'IT Стол упаковки №1', type: 'PACKAGING_STATION', capacity: 1 },
  });

  await prisma.deliveryZone.upsert({
    where: { id: FIX.zoneId },
    update: { isActive: true },
    create: {
      id: FIX.zoneId, code: 'IT-ZONE', name: 'IT Зона',
      baseFee: PRICES.zoneBaseFee, perKmRate: PRICES.zonePerKmRate, maxDistanceKm: 10,
      freeDeliveryThreshold: null, minOrderAmount: 0,
      etaMinMinutes: 20, etaMaxMinutes: 40,
      supportedAddresses: [{ address: DELIVERY_ADDRESS, distanceKm: PRICES.zoneDistanceKm }],
    },
  });
}
