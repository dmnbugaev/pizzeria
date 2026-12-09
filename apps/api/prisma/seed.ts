import { createHash } from 'node:crypto';
import * as argon2 from 'argon2';
import {
  CartStatus,
  DeliveryAttemptStatus,
  DeliveryStatus,
  KitchenResourceType,
  KitchenTaskStatus,
  NotificationChannel,
  NotificationStatus,
  OptionAction,
  OrderStatus,
  OutboxStatus,
  PaymentAttemptStatus,
  PaymentStatus,
  Prisma,
  PrismaClient,
  ProblemStatus,
  ProblemType,
  ProductKind,
  PromotionKind,
  QualityCheckStatus,
  QuoteStatus,
  RefundStatus,
  UserRole,
  VehicleType,
} from '@prisma/client';

const DEMO_NOW = new Date('2026-12-01T12:00:00.000Z');
const DEMO_PASSWORD = 'AnimePizza2026!';
const DEMO_EMAILS = [
  'customer@anime-pizza.local',
  'admin@anime-pizza.local',
  'kitchen@anime-pizza.local',
  'courier@anime-pizza.local',
] as const;
const LOCAL_DATABASE_HOSTS = new Set([
  'localhost',
  '127.0.0.1',
  '::1',
  'postgres',
  'db',
  'host.docker.internal',
]);

let idSequence = 0;
function nextId(): string {
  idSequence += 1;
  return `00000000-0000-4000-8000-${idSequence.toString(16).padStart(12, '0')}`;
}

function createRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

const random = createRandom(0x41e1);

function addMinutes(value: Date, minutes: number): Date {
  return new Date(value.getTime() + minutes * 60_000);
}

function moneyMultiplier(basePrice: number, multiplierBps: number): number {
  return Math.round((basePrice * multiplierBps) / 10_000);
}

function assertSafeDemoRun(): void {
  if (process.env.ALLOW_DEMO_SEED !== 'true') {
    throw new Error(
      'Refusing demo reset: set ALLOW_DEMO_SEED=true explicitly for a disposable local database.',
    );
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Demo seed is forbidden when NODE_ENV=production.');
  }

  const databaseUrl = process.env.DATABASE_URL;
  if (databaseUrl === undefined || databaseUrl.length === 0) {
    throw new Error('DATABASE_URL is required.');
  }

  const hostname = new URL(databaseUrl).hostname;
  if (!LOCAL_DATABASE_HOSTS.has(hostname)) {
    throw new Error(
      `Demo reset is restricted to local/compose database hosts; received ${hostname}.`,
    );
  }
}

async function resetDemoData(transaction: Prisma.TransactionClient): Promise<void> {
  await transaction.outboxEvent.deleteMany();
  await transaction.idempotencyRecord.deleteMany();
  await transaction.auditLog.deleteMany();
  await transaction.processExecutionEvent.deleteMany();
  await transaction.businessProcessDefinition.deleteMany();
  await transaction.orderTimePrediction.deleteMany();
  await transaction.orderCalculationSnapshot.deleteMany();
  await transaction.modelVersion.deleteMany();
  await transaction.mathematicalModelConfiguration.deleteMany();
  await transaction.notificationDeliveryAttempt.deleteMany();
  await transaction.notification.deleteMany();
  await transaction.qualityCheck.deleteMany();
  await transaction.kitchenTask.deleteMany();
  await transaction.kitchenResource.deleteMany();
  await transaction.refund.deleteMany();
  await transaction.paymentAttempt.deleteMany();
  await transaction.payment.deleteMany();
  await transaction.delivery.deleteMany();
  await transaction.orderProblem.deleteMany();
  await transaction.orderStatusHistory.deleteMany();
  await transaction.orderItemIngredient.deleteMany();
  await transaction.orderItem.deleteMany();
  await transaction.order.deleteMany();
  await transaction.checkoutQuote.deleteMany();
  await transaction.cartItemOption.deleteMany();
  await transaction.cartItem.deleteMany();
  await transaction.cart.deleteMany();
  await transaction.comboItem.deleteMany();
  await transaction.combo.deleteMany();
  await transaction.productIngredient.deleteMany();
  await transaction.pricingRule.deleteMany();
  await transaction.promotion.deleteMany();
  await transaction.product.deleteMany();
  await transaction.productCategory.deleteMany();
  await transaction.ingredient.deleteMany();
  await transaction.doughType.deleteMany();
  await transaction.pizzaSize.deleteMany();
  await transaction.deliveryAddress.deleteMany();
  await transaction.courier.deleteMany();
  await transaction.deliveryZone.deleteMany();
  await transaction.customerProfile.deleteMany();
  await transaction.user.deleteMany();
}

const pizzaNames = [
  'Сакура Маргарита', 'Токийский дракон', 'Самурай Пепперони', 'Сёгун BBQ',
  'Кицунэ Делюкс', 'Неоновый Токио', 'Ронин', 'Они Спайси', 'Киото Четыре сыра',
  'Мисо Чикен', 'Лунная сакура', 'Красный дракон', 'Кавайи Чиз', 'Императорская',
  'Хокку Сырная', 'Сэнсэй Тунец', 'Тануки Грибная', 'Ниндзя Куриная',
  'Умами Лосось', 'Сибуя Неон', 'Ханами Ветчина', 'Каппа Овощная',
  'Тэмпура Морская', 'Звезда Осаки', 'Аки Праздничная',
] as const;
const drinkNames = [
  'Матча Латте', 'Лимонад Юдзу', 'Сакура Сода', 'Рамунэ Оригинал', 'Чай Ходзитя',
  'Манго Милкшейк', 'Кола', 'Вода без газа', 'Вода с газом', 'Кальпис',
] as const;
const snackNames = [
  'Гёдза с курицей', 'Курица Карааге', 'Эдамаме', 'Такояки', 'Онигири',
  'Мисо-суп', 'Салат из водорослей', 'Овощи Тэмпура', 'Сырные палочки',
  'Картофель Они',
] as const;
const dessertNames = [
  'Чизкейк Матча', 'Моти Трио', 'Дораяки', 'Тайяки', 'Мороженое Чёрный кунжут',
] as const;
const sauceNames = ['Спайси Майо', 'Терияки', 'Тонкацу', 'Чесночный крем', 'Юдзу Косё'] as const;
const comboNames = [
  'Аниме-вечер на двоих', 'Сёнэн Вечеринка', 'Семейный набор Кицунэ',
  'Косплей Обед', 'Кинонабор Отаку',
] as const;
const ingredientData = [
  ['Моцарелла', 7900, ['молоко']], ['Пармезан', 9900, ['молоко']],
  ['Томатный соус', 3900, []], ['Пепперони', 12900, []], ['Курица', 11900, []],
  ['Бекон', 12900, []], ['Ветчина', 10900, []], ['Говядина', 15900, []],
  ['Креветки', 18900, ['ракообразные']], ['Лосось', 19900, ['рыба']],
  ['Шампиньоны', 7900, []], ['Лук', 3900, []], ['Болгарский перец', 4900, []],
  ['Оливки', 5900, []], ['Халапеньо', 4900, []], ['Кукуруза', 3900, []],
  ['Ананас', 5900, []], ['Базилик', 2900, []], ['Шрирача', 3900, []],
  ['Сливочный сыр', 8900, ['молоко']],
] as const;

const statusPaths: Record<OrderStatus, OrderStatus[]> = {
  CREATED: [OrderStatus.CREATED],
  PENDING_PAYMENT: [OrderStatus.CREATED, OrderStatus.PENDING_PAYMENT],
  PAYMENT_FAILED: [OrderStatus.CREATED, OrderStatus.PENDING_PAYMENT, OrderStatus.PAYMENT_FAILED],
  PENDING_CONFIRMATION: [
    OrderStatus.CREATED,
    OrderStatus.PENDING_PAYMENT,
    OrderStatus.PENDING_CONFIRMATION,
  ],
  CONFIRMED: [
    OrderStatus.CREATED,
    OrderStatus.PENDING_PAYMENT,
    OrderStatus.PENDING_CONFIRMATION,
    OrderStatus.CONFIRMED,
  ],
  COOKING: [
    OrderStatus.CREATED,
    OrderStatus.PENDING_PAYMENT,
    OrderStatus.PENDING_CONFIRMATION,
    OrderStatus.CONFIRMED,
    OrderStatus.COOKING,
  ],
  QUALITY_CHECK: [
    OrderStatus.CREATED,
    OrderStatus.PENDING_PAYMENT,
    OrderStatus.PENDING_CONFIRMATION,
    OrderStatus.CONFIRMED,
    OrderStatus.COOKING,
    OrderStatus.QUALITY_CHECK,
  ],
  REQUIRES_RESOLUTION: [
    OrderStatus.CREATED,
    OrderStatus.PENDING_PAYMENT,
    OrderStatus.PENDING_CONFIRMATION,
    OrderStatus.CONFIRMED,
    OrderStatus.COOKING,
    OrderStatus.QUALITY_CHECK,
    OrderStatus.REQUIRES_RESOLUTION,
  ],
  PACKAGING: [
    OrderStatus.CREATED,
    OrderStatus.PENDING_PAYMENT,
    OrderStatus.PENDING_CONFIRMATION,
    OrderStatus.CONFIRMED,
    OrderStatus.COOKING,
    OrderStatus.QUALITY_CHECK,
    OrderStatus.PACKAGING,
  ],
  READY: [
    OrderStatus.CREATED,
    OrderStatus.PENDING_PAYMENT,
    OrderStatus.PENDING_CONFIRMATION,
    OrderStatus.CONFIRMED,
    OrderStatus.COOKING,
    OrderStatus.QUALITY_CHECK,
    OrderStatus.PACKAGING,
    OrderStatus.READY,
  ],
  DELIVERING: [
    OrderStatus.CREATED,
    OrderStatus.PENDING_PAYMENT,
    OrderStatus.PENDING_CONFIRMATION,
    OrderStatus.CONFIRMED,
    OrderStatus.COOKING,
    OrderStatus.QUALITY_CHECK,
    OrderStatus.PACKAGING,
    OrderStatus.READY,
    OrderStatus.DELIVERING,
  ],
  COMPLETED: [
    OrderStatus.CREATED,
    OrderStatus.PENDING_PAYMENT,
    OrderStatus.PENDING_CONFIRMATION,
    OrderStatus.CONFIRMED,
    OrderStatus.COOKING,
    OrderStatus.QUALITY_CHECK,
    OrderStatus.PACKAGING,
    OrderStatus.READY,
    OrderStatus.DELIVERING,
    OrderStatus.COMPLETED,
  ],
  REJECTED: [
    OrderStatus.CREATED,
    OrderStatus.PENDING_PAYMENT,
    OrderStatus.PENDING_CONFIRMATION,
    OrderStatus.REJECTED,
  ],
  CANCELLED: [
    OrderStatus.CREATED,
    OrderStatus.PENDING_PAYMENT,
    OrderStatus.PENDING_CONFIRMATION,
    OrderStatus.CONFIRMED,
    OrderStatus.CANCELLED,
  ],
};

const statusOffsets: Record<OrderStatus, number> = {
  CREATED: 0,
  PENDING_PAYMENT: 1,
  PAYMENT_FAILED: 3,
  PENDING_CONFIRMATION: 3,
  CONFIRMED: 5,
  COOKING: 8,
  QUALITY_CHECK: 25,
  REQUIRES_RESOLUTION: 28,
  PACKAGING: 30,
  READY: 35,
  DELIVERING: 40,
  COMPLETED: 70,
  REJECTED: 10,
  CANCELLED: 15,
};

function selectOrderStatus(index: number, ageMinutes: number): OrderStatus {
  if (index % 20 === 3) return OrderStatus.PAYMENT_FAILED;
  if (index % 20 === 7) return OrderStatus.REJECTED;
  if (index % 20 === 11) return OrderStatus.CANCELLED;
  if (ageMinutes < 2) return OrderStatus.CREATED;
  if (ageMinutes < 5) return OrderStatus.PENDING_PAYMENT;
  if (ageMinutes < 10) return OrderStatus.PENDING_CONFIRMATION;
  if (ageMinutes < 30) return OrderStatus.CONFIRMED;
  if (ageMinutes < 60) return OrderStatus.COOKING;
  if (ageMinutes < 80) return OrderStatus.QUALITY_CHECK;
  if (ageMinutes < 180 && index % 4 === 0) {
    return OrderStatus.REQUIRES_RESOLUTION;
  }
  if (ageMinutes < 95) return OrderStatus.PACKAGING;
  if (ageMinutes < 120) return OrderStatus.READY;
  if (ageMinutes < 180) return OrderStatus.DELIVERING;
  return OrderStatus.COMPLETED;
}

function actorForStatus(
  status: OrderStatus,
  customerId: string,
  kitchenId: string,
  courierId: string,
): string | null {
  if (status === OrderStatus.CREATED || status === OrderStatus.PENDING_PAYMENT) {
    return customerId;
  }
  if (
    status === OrderStatus.COOKING ||
    status === OrderStatus.QUALITY_CHECK ||
    status === OrderStatus.REQUIRES_RESOLUTION ||
    status === OrderStatus.PACKAGING ||
    status === OrderStatus.READY
  ) {
    return kitchenId;
  }
  if (status === OrderStatus.DELIVERING || status === OrderStatus.COMPLETED) {
    return courierId;
  }
  return null;
}

interface SeedResult {
  users: number;
  products: number;
  orders: number;
  orderItems: number;
  payments: number;
  notifications: number;
}

async function seedDemoData(
  transaction: Prisma.TransactionClient,
  passwordHash: string,
): Promise<SeedResult> {
  const users: Prisma.UserCreateManyInput[] = [];
  const customerUsers: Prisma.UserCreateManyInput[] = [];
  const adminUsers: Prisma.UserCreateManyInput[] = [];
  const kitchenUsers: Prisma.UserCreateManyInput[] = [];
  const courierUsers: Prisma.UserCreateManyInput[] = [];

  for (let index = 0; index < 30; index += 1) {
    const row: Prisma.UserCreateManyInput = {
      id: nextId(),
      email:
        index === 0
          ? DEMO_EMAILS[0]
          : `customer${String(index + 1).padStart(2, '0')}@anime-pizza.local`,
      passwordHash,
      role: UserRole.CUSTOMER,
      firstName: index === 0 ? 'Акира' : `Гость${index + 1}`,
      lastName: 'Соколов',
      phone: `+7900${String(1000000 + index).padStart(7, '0')}`,
      createdAt: addMinutes(DEMO_NOW, -200_000),
      updatedAt: addMinutes(DEMO_NOW, -200_000),
    };
    users.push(row);
    customerUsers.push(row);
  }
  for (let index = 0; index < 2; index += 1) {
    const row: Prisma.UserCreateManyInput = {
      id: nextId(),
      email: index === 0 ? DEMO_EMAILS[1] : 'admin02@anime-pizza.local',
      passwordHash,
      role: UserRole.ADMIN,
      firstName: index === 0 ? 'Мия' : 'Операционный',
      lastName: 'Администратор',
      phone: `+7910${String(1000000 + index).padStart(7, '0')}`,
      createdAt: addMinutes(DEMO_NOW, -200_000),
      updatedAt: addMinutes(DEMO_NOW, -200_000),
    };
    users.push(row);
    adminUsers.push(row);
  }
  for (let index = 0; index < 4; index += 1) {
    const row: Prisma.UserCreateManyInput = {
      id: nextId(),
      email:
        index === 0
          ? DEMO_EMAILS[2]
          : `kitchen${String(index + 1).padStart(2, '0')}@anime-pizza.local`,
      passwordHash,
      role: UserRole.KITCHEN,
      firstName: index === 0 ? 'Рен' : `Повар${index + 1}`,
      lastName: 'Кухонный',
      phone: `+7920${String(1000000 + index).padStart(7, '0')}`,
      createdAt: addMinutes(DEMO_NOW, -200_000),
      updatedAt: addMinutes(DEMO_NOW, -200_000),
    };
    users.push(row);
    kitchenUsers.push(row);
  }
  for (let index = 0; index < 5; index += 1) {
    const row: Prisma.UserCreateManyInput = {
      id: nextId(),
      email:
        index === 0
          ? DEMO_EMAILS[3]
          : `courier${String(index + 1).padStart(2, '0')}@anime-pizza.local`,
      passwordHash,
      role: UserRole.COURIER,
      firstName: index === 0 ? 'Юта' : `Курьер${index + 1}`,
      lastName: 'Доставкин',
      phone: `+7930${String(1000000 + index).padStart(7, '0')}`,
      createdAt: addMinutes(DEMO_NOW, -200_000),
      updatedAt: addMinutes(DEMO_NOW, -200_000),
    };
    users.push(row);
    courierUsers.push(row);
  }

  const categories: Prisma.ProductCategoryCreateManyInput[] = [
    ProductKind.PIZZA,
    ProductKind.DRINK,
    ProductKind.SNACK,
    ProductKind.DESSERT,
    ProductKind.COMBO,
    ProductKind.SAUCE,
  ].map((kind, index) => ({
    id: nextId(),
    slug: kind.toLowerCase(),
    name: ['Пицца', 'Напитки', 'Закуски', 'Десерты', 'Комбо', 'Соусы'][index] ?? kind,
    sortOrder: index,
  }));
  const categoryByKind = new Map<ProductKind, string>();
  for (let index = 0; index < categories.length; index += 1) {
    const kind = [
      ProductKind.PIZZA,
      ProductKind.DRINK,
      ProductKind.SNACK,
      ProductKind.DESSERT,
      ProductKind.COMBO,
      ProductKind.SAUCE,
    ][index];
    const category = categories[index];
    if (kind !== undefined && category?.id !== undefined) {
      categoryByKind.set(kind, category.id);
    }
  }

  const products: Prisma.ProductCreateManyInput[] = [];
  const pizzas: Prisma.ProductCreateManyInput[] = [];
  const drinks: Prisma.ProductCreateManyInput[] = [];
  const snacks: Prisma.ProductCreateManyInput[] = [];
  const desserts: Prisma.ProductCreateManyInput[] = [];
  const combos: Prisma.ProductCreateManyInput[] = [];

  function addProduct(
    target: Prisma.ProductCreateManyInput[],
    name: string,
    kind: ProductKind,
    index: number,
    basePrice: number,
  ): void {
    const id = nextId();
    const categoryId = categoryByKind.get(kind);
    if (categoryId === undefined) throw new Error(`Missing category for ${kind}`);
    const row: Prisma.ProductCreateManyInput = {
      id,
      categoryId,
      sku: `${kind}-${String(index + 1).padStart(3, '0')}`,
      name,
      description: kind === ProductKind.PIZZA
        ? `${name} — фирменная пицца с соусом, сыром и оригинальным сочетанием ингредиентов.`
        : kind === ProductKind.COMBO
          ? `${name} — выгодный набор фирменных блюд Anime Pizza.`
          : `${name} — фирменная позиция меню Anime Pizza.`,
      kind,
      basePrice,
      isPopular: index < 4,
      isNew: index % 5 === 0,
      spicyLevel: kind === ProductKind.PIZZA && index % 7 === 0 ? 2 : 0,
      imageUrl: `/images/products/${kind.toLowerCase()}.svg`,
      isCustomizable: kind === ProductKind.PIZZA,
      createdAt: addMinutes(DEMO_NOW, -180_000),
      updatedAt: addMinutes(DEMO_NOW, -180_000),
    };
    products.push(row);
    target.push(row);
  }

  pizzaNames.forEach((name, index) =>
    addProduct(pizzas, name, ProductKind.PIZZA, index, 49_900 + index * 1500),
  );
  drinkNames.forEach((name, index) =>
    addProduct(drinks, name, ProductKind.DRINK, index, 8900 + index * 700),
  );
  snackNames.forEach((name, index) =>
    addProduct(snacks, name, ProductKind.SNACK, index, 12_900 + index * 900),
  );
  dessertNames.forEach((name, index) =>
    addProduct(desserts, name, ProductKind.DESSERT, index, 18_900 + index * 1200),
  );
  sauceNames.forEach((name, index) =>
    addProduct([], name, ProductKind.SAUCE, index, 4900 + index * 500),
  );
  comboNames.forEach((name, index) =>
    addProduct(combos, name, ProductKind.COMBO, index, 99_900 + index * 20_000),
  );

  const ingredients: Prisma.IngredientCreateManyInput[] = ingredientData.map(
    ([name, extraPrice, allergens], index) => ({
      id: nextId(),
      sku: `ING-${String(index + 1).padStart(3, '0')}`,
      name,
      extraPrice,
      allergens: [...allergens],
    }),
  );
  const productIngredients: Prisma.ProductIngredientCreateManyInput[] = [];
  const recipes = new Map<string, Prisma.ProductIngredientCreateManyInput[]>();
  pizzas.forEach((pizza, pizzaIndex) => {
    const recipe: Prisma.ProductIngredientCreateManyInput[] = [];
    for (let offset = 0; offset < 4; offset += 1) {
      const ingredient = ingredients[(pizzaIndex * 3 + offset * 5) % ingredients.length];
      if (ingredient?.id === undefined || pizza.id === undefined) continue;
      const row: Prisma.ProductIngredientCreateManyInput = {
        productId: pizza.id,
        ingredientId: ingredient.id,
        isDefault: offset < 3,
        isRemovable: offset !== 0,
        extraPrice: ingredient.extraPrice,
      };
      recipe.push(row);
      productIngredients.push(row);
    }
    recipes.set(String(pizza.id), recipe);
  });

  const pizzaSizes: Prisma.PizzaSizeCreateManyInput[] = [
    {
      id: nextId(),
      code: 'SMALL',
      name: 'Маленькая 25 см',
      diameterCm: 25,
      priceMultiplierBps: 8000,
      sortOrder: 0,
    },
    {
      id: nextId(),
      code: 'MEDIUM',
      name: 'Средняя 30 см',
      diameterCm: 30,
      priceMultiplierBps: 10000,
      sortOrder: 1,
    },
    {
      id: nextId(),
      code: 'LARGE',
      name: 'Большая 35 см',
      diameterCm: 35,
      priceMultiplierBps: 12500,
      sortOrder: 2,
    },
  ];
  const doughTypes: Prisma.DoughTypeCreateManyInput[] = [
    { id: nextId(), code: 'CLASSIC', name: 'Классическое', priceDelta: 0 },
    { id: nextId(), code: 'THIN', name: 'Тонкое', priceDelta: 0 },
    { id: nextId(), code: 'CHEESE_CRUST', name: 'Сырный борт', priceDelta: 9900 },
  ];

  const comboRows: Prisma.ComboCreateManyInput[] = combos.map((combo) => ({
    productId: String(combo.id),
  }));
  const comboItems: Prisma.ComboItemCreateManyInput[] = [];
  combos.forEach((combo, index) => {
    const components = [
      { product: pizzas[index % pizzas.length], quantity: index === 1 ? 2 : 1 },
      { product: drinks[(index * 2) % drinks.length], quantity: 2 },
      { product: snacks[index % snacks.length], quantity: 1 },
    ];
    if (index >= 2) {
      components.push({ product: desserts[index % desserts.length], quantity: 1 });
    }
    for (const component of components) {
      if (combo.id === undefined || component.product?.id === undefined) continue;
      comboItems.push({
        comboId: String(combo.id),
        productId: String(component.product.id),
        quantity: component.quantity,
      });
    }
  });

  const promotions: Prisma.PromotionCreateManyInput[] = [
    {
      id: nextId(),
      code: 'WELCOME10',
      name: 'Приветственная скидка 10%',
      kind: PromotionKind.PERCENTAGE,
      value: 1000,
      priority: 100,
      startsAt: new Date('2026-01-01T00:00:00.000Z'),
      endsAt: new Date('2027-01-01T00:00:00.000Z'),
    },
    {
      id: nextId(),
      code: 'FREE_DELIVERY',
      name: 'Бесплатная доставка от 2000 ₽',
      kind: PromotionKind.FREE_DELIVERY,
      value: 0,
      priority: 50,
      startsAt: new Date('2026-01-01T00:00:00.000Z'),
      endsAt: new Date('2027-01-01T00:00:00.000Z'),
    },
    {
      id: nextId(),
      code: 'FIXED500',
      name: 'Скидка 500 ₽',
      kind: PromotionKind.FIXED_AMOUNT,
      value: 50_000,
      priority: 10,
      startsAt: new Date('2026-06-01T00:00:00.000Z'),
      endsAt: new Date('2027-01-01T00:00:00.000Z'),
    },
  ];
  const welcomePromotionId = String(promotions[0]?.id);
  const pricingRules: Prisma.PricingRuleCreateManyInput[] = [
    {
      id: nextId(),
      promotionId: String(promotions[0]?.id),
      minOrderAmount: 50_000,
      discountPercentBps: 1000,
    },
    {
      id: nextId(),
      promotionId: String(promotions[1]?.id),
      minOrderAmount: 200_000,
      freeDelivery: true,
    },
    {
      id: nextId(),
      promotionId: String(promotions[2]?.id),
      minOrderAmount: 150_000,
      discountAmount: 50_000,
    },
  ];

  const zones: Prisma.DeliveryZoneCreateManyInput[] = [
    {
      id: nextId(),
      code: 'CENTER',
      name: 'Центр',
      baseFee: 14_900,
      perKmRate: 4_900,
      maxDistanceKm: 6,
      freeDeliveryThreshold: 200_000,
      supportedAddresses: [
        { address: 'Тверская улица, 1', distanceKm: 1.2 },
        { address: 'Никольская улица, 10', distanceKm: 2.4 },
        { address: 'Аниме-проспект, 1', distanceKm: 3.1 },
      ],
      minOrderAmount: 50_000,
      etaMinMinutes: 20,
      etaMaxMinutes: 35,
    },
    {
      id: nextId(),
      code: 'NORTH',
      name: 'Север',
      baseFee: 19_900,
      perKmRate: 5_900,
      maxDistanceKm: 10,
      freeDeliveryThreshold: 220_000,
      supportedAddresses: [
        { address: 'Ленинградский проспект, 15', distanceKm: 5.2 },
        { address: 'Аниме-проспект, 2', distanceKm: 6.4 },
      ],
      minOrderAmount: 60_000,
      etaMinMinutes: 30,
      etaMaxMinutes: 45,
    },
    {
      id: nextId(),
      code: 'SOUTH',
      name: 'Юг',
      baseFee: 19_900,
      perKmRate: 5_500,
      maxDistanceKm: 9,
      freeDeliveryThreshold: 220_000,
      supportedAddresses: [
        { address: 'Ленинский проспект, 20', distanceKm: 4.6 },
        { address: 'Аниме-проспект, 3', distanceKm: 5.8 },
      ],
      minOrderAmount: 60_000,
      etaMinMinutes: 25,
      etaMaxMinutes: 40,
    },
    {
      id: nextId(),
      code: 'WEST',
      name: 'Запад',
      baseFee: 24_900,
      perKmRate: 6_500,
      maxDistanceKm: 12,
      freeDeliveryThreshold: 250_000,
      supportedAddresses: [
        { address: 'Кутузовский проспект, 12', distanceKm: 7.3 },
        { address: 'Аниме-проспект, 4', distanceKm: 8.1 },
      ],
      minOrderAmount: 70_000,
      etaMinMinutes: 35,
      etaMaxMinutes: 55,
    },
    {
      id: nextId(),
      code: 'EAST',
      name: 'Восток',
      baseFee: 24_900,
      perKmRate: 6_500,
      maxDistanceKm: 12,
      freeDeliveryThreshold: 250_000,
      supportedAddresses: [
        { address: 'Шоссе Энтузиастов, 8', distanceKm: 6.8 },
        { address: 'Аниме-проспект, 5', distanceKm: 7.7 },
      ],
      minOrderAmount: 70_000,
      etaMinMinutes: 35,
      etaMaxMinutes: 50,
    },
  ];
  const addresses: Prisma.DeliveryAddressCreateManyInput[] = customerUsers.map(
    (customer, index) => ({
      id: nextId(),
      userId: String(customer.id),
      zoneId: String(zones[index % zones.length]?.id),
      label: 'Дом',
      street: 'Аниме-проспект',
      building: String((index % 12) + 1),
      apartment: String(index + 10),
      entrance: String((index % 4) + 1),
      latitude: 55.75 + index * 0.001,
      longitude: 37.61 + index * 0.001,
      createdAt: addMinutes(DEMO_NOW, -190_000),
    }),
  );
  const couriers: Prisma.CourierCreateManyInput[] = courierUsers.map((courier, index) => ({
    userId: String(courier.id),
    zoneId: String(zones[index % zones.length]?.id),
    vehicle:
      [VehicleType.BICYCLE, VehicleType.SCOOTER, VehicleType.CAR][index % 3] ?? VehicleType.BICYCLE,
    createdAt: addMinutes(DEMO_NOW, -180_000),
    updatedAt: addMinutes(DEMO_NOW, -180_000),
  }));
  const kitchenResources: Prisma.KitchenResourceCreateManyInput[] = [
    { id: nextId(), name: 'Печь 1', type: KitchenResourceType.OVEN, capacity: 4 },
    { id: nextId(), name: 'Печь 2', type: KitchenResourceType.OVEN, capacity: 4 },
    { id: nextId(), name: 'Станция подготовки', type: KitchenResourceType.PREP_STATION, capacity: 6 },
    {
      id: nextId(),
      name: 'Станция упаковки',
      type: KitchenResourceType.PACKAGING_STATION,
      capacity: 3,
    },
  ];

  const pricingConfigurationId = nextId();
  const predictionConfigurationId = nextId();
  const modelConfigurations: Prisma.MathematicalModelConfigurationCreateManyInput[] = [
    {
      id: pricingConfigurationId,
      code: 'checkout-pricing',
      name: 'Расчёт оформления заказа',
      description: 'Детерминированный расчёт позиций, акций и доставки.',
    },
    {
      id: predictionConfigurationId,
      code: 'order-time',
      name: 'Прогноз времени заказа',
      description: 'Загрузка кухни и расчётное время доставки по зоне.',
    },
  ];
  const pricingModelVersionId = nextId();
  const predictionModelVersionId = nextId();
  const modelVersions: Prisma.ModelVersionCreateManyInput[] = [
    {
      id: pricingModelVersionId,
      configurationId: pricingConfigurationId,
      version: 1,
      algorithm: 'integer-kopecks-v1',
      parameters: { currency: 'RUB', freeDeliveryThreshold: 200_000 },
      validFrom: new Date('2026-01-01T00:00:00.000Z'),
    },
    {
      id: predictionModelVersionId,
      configurationId: predictionConfigurationId,
      version: 1,
      algorithm: 'workload-zone-eta-v1',
      parameters: {
        pizzaMinutes: 10, otherMinutes: 2, baseMinutes: 5,
        confirmMinutes: 3, queueItemMinutes: 1, prepMinutes: 7, bakeMinutes: 12,
        qualityMinutes: 3, packMinutes: 4, courierSpeedKmh: 25,
        courierWaitMinutes: 5, handoffMinutes: 2, customerHandoffMinutes: 3,
      },
      validFrom: new Date('2026-01-01T00:00:00.000Z'),
    },
  ];
  const processDefinitionId = nextId();
  const processDefinitions: Prisma.BusinessProcessDefinitionCreateManyInput[] = [
    {
      id: processDefinitionId,
      code: 'order-lifecycle',
      name: 'Жизненный цикл заказа',
      version: 1,
      definition: { statuses: Object.values(OrderStatus), paymentRequiredBeforeConfirmation: true },
    },
    {
      id: nextId(),
      code: 'order-processing',
      name: 'Оформление и обработка заказа',
      version: 1,
      definition: { processId: 'Process_OrderProcessing', file: 'docs/diagrams/order-processing.bpmn' },
    },
    {
      id: nextId(),
      code: 'order-fulfillment',
      name: 'Приготовление и выполнение заказа',
      version: 1,
      definition: { processId: 'Process_OrderFulfillment', file: 'docs/diagrams/order-fulfillment.bpmn' },
    },
  ];

  const carts: Prisma.CartCreateManyInput[] = [];
  const cartItems: Prisma.CartItemCreateManyInput[] = [];
  const cartOptions: Prisma.CartItemOptionCreateManyInput[] = [];
  const quotes: Prisma.CheckoutQuoteCreateManyInput[] = [];
  const orders: Prisma.OrderCreateManyInput[] = [];
  const orderItems: Prisma.OrderItemCreateManyInput[] = [];
  const orderItemIngredients: Prisma.OrderItemIngredientCreateManyInput[] = [];
  const statusHistory: Prisma.OrderStatusHistoryCreateManyInput[] = [];
  const problems: Prisma.OrderProblemCreateManyInput[] = [];
  const payments: Prisma.PaymentCreateManyInput[] = [];
  const paymentAttempts: Prisma.PaymentAttemptCreateManyInput[] = [];
  const refunds: Prisma.RefundCreateManyInput[] = [];
  const deliveries: Prisma.DeliveryCreateManyInput[] = [];
  const kitchenTasks: Prisma.KitchenTaskCreateManyInput[] = [];
  const qualityChecks: Prisma.QualityCheckCreateManyInput[] = [];
  const notifications: Prisma.NotificationCreateManyInput[] = [];
  const notificationAttempts: Prisma.NotificationDeliveryAttemptCreateManyInput[] = [];
  const calculations: Prisma.OrderCalculationSnapshotCreateManyInput[] = [];
  const predictions: Prisma.OrderTimePredictionCreateManyInput[] = [];
  const processEvents: Prisma.ProcessExecutionEventCreateManyInput[] = [];
  const auditLogs: Prisma.AuditLogCreateManyInput[] = [];
  const idempotencyRecords: Prisma.IdempotencyRecordCreateManyInput[] = [];
  const outboxEvents: Prisma.OutboxEventCreateManyInput[] = [];
  const loyaltyPoints = new Map<string, number>();

  const sellableProducts = [...pizzas, ...drinks, ...snacks, ...desserts];

  for (let index = 0; index < 200; index += 1) {
    const ageMinutes = Math.floor((index * 120 * 24 * 60) / 199);
    const createdAt = addMinutes(DEMO_NOW, -ageMinutes);
    const status = selectOrderStatus(index, ageMinutes);
    const path = statusPaths[status];
    const lastEventAt = addMinutes(createdAt, statusOffsets[status]);
    const customer = customerUsers[index % customerUsers.length];
    const kitchen = kitchenUsers[index % kitchenUsers.length];
    const courier = courierUsers[index % courierUsers.length];
    const address = addresses[index % addresses.length];
    const zone = zones[index % zones.length];
    if (!customer || !kitchen || !courier || !address || !zone) {
      throw new Error('Demo relation generation failed.');
    }

    const orderId = nextId();
    const cartId = nextId();
    const quoteId = nextId();
    const number = `AP-2026-${100001 + index}`;
    carts.push({
      id: cartId,
      customerId: String(customer.id),
      status: CartStatus.CHECKED_OUT,
      version: 2,
      createdAt: addMinutes(createdAt, -5),
      updatedAt: createdAt,
    });

    let subtotal = 0;
    let preparationMinutes = 5;
    const quoteLines: object[] = [];
    const itemCount = 1 + Math.floor(random() * 3);
    for (let itemIndex = 0; itemIndex < itemCount; itemIndex += 1) {
      const useCombo = itemIndex === 0 && index % 7 === 0;
      const usePizza = !useCombo && (itemIndex === 0 || random() < 0.6);
      const product = useCombo
        ? combos[(index + itemIndex) % combos.length]
        : usePizza
          ? pizzas[(index * 3 + itemIndex) % pizzas.length]
          : sellableProducts[
              pizzas.length + Math.floor(random() * (sellableProducts.length - pizzas.length))
            ];
      if (!product) throw new Error('Unable to select a product.');
      const quantity = random() < 0.2 ? 2 : 1;
      const size = usePizza ? pizzaSizes[Math.floor(random() * pizzaSizes.length)] : undefined;
      const dough = usePizza ? doughTypes[Math.floor(random() * doughTypes.length)] : undefined;
      const unitPrice = usePizza
        ? moneyMultiplier(product.basePrice, size?.priceMultiplierBps ?? 10_000) +
          (dough?.priceDelta ?? 0)
        : product.basePrice;
      const cartItemId = nextId();
      const orderItemId = nextId();
      let ingredientsTotal = 0;
      const recipe = usePizza ? (recipes.get(String(product.id)) ?? []) : [];

      if (recipe.length > 0) {
        const included = recipe[0];
        const includedIngredient = ingredients.find((row) => row.id === included?.ingredientId);
        if (included && includedIngredient) {
          cartOptions.push({
            id: nextId(),
            cartItemId,
            ingredientId: String(included.ingredientId),
            action: OptionAction.INCLUDED,
            quantity: 1,
            unitPrice: 0,
          });
          orderItemIngredients.push({
            id: nextId(),
            orderItemId,
            ingredientId: String(included.ingredientId),
            nameSnapshot: includedIngredient.name,
            action: OptionAction.INCLUDED,
            quantity: 1,
            unitPrice: 0,
            total: 0,
          });
        }
        if (random() < 0.45) {
          const extra = recipe[1];
          const extraIngredient = ingredients.find((row) => row.id === extra?.ingredientId);
          if (extra && extraIngredient) {
            const extraTotal = extraIngredient.extraPrice * quantity;
            ingredientsTotal += extraTotal;
            cartOptions.push({
              id: nextId(),
              cartItemId,
              ingredientId: String(extra.ingredientId),
              action: OptionAction.EXTRA,
              quantity: 1,
              unitPrice: extraIngredient.extraPrice,
            });
            orderItemIngredients.push({
              id: nextId(),
              orderItemId,
              ingredientId: String(extra.ingredientId),
              nameSnapshot: extraIngredient.name,
              action: OptionAction.EXTRA,
              quantity: 1,
              unitPrice: extraIngredient.extraPrice,
              total: extraTotal,
            });
          }
        }
        if (random() < 0.12 && recipe[2]) {
          const removed = recipe[2];
          const removedIngredient = ingredients.find((row) => row.id === removed.ingredientId);
          if (removedIngredient) {
            cartOptions.push({
              id: nextId(),
              cartItemId,
              ingredientId: String(removed.ingredientId),
              action: OptionAction.REMOVED,
              quantity: 1,
              unitPrice: 0,
            });
            orderItemIngredients.push({
              id: nextId(),
              orderItemId,
              ingredientId: String(removed.ingredientId),
              nameSnapshot: removedIngredient.name,
              action: OptionAction.REMOVED,
              quantity: 1,
              unitPrice: 0,
              total: 0,
            });
          }
        }
      }

      const itemTotal = unitPrice * quantity + ingredientsTotal;
      subtotal += itemTotal;
      preparationMinutes +=
        (product.kind === ProductKind.PIZZA ? 10 : product.kind === ProductKind.COMBO ? 14 : 2) *
        quantity;
      cartItems.push({
        id: cartItemId,
        cartId,
        productId: String(product.id),
        pizzaSizeId: size?.id ?? null,
        doughTypeId: dough?.id ?? null,
        quantity,
        unitPrice,
        createdAt: addMinutes(createdAt, -5),
        updatedAt: createdAt,
      });
      orderItems.push({
        id: orderItemId,
        orderId,
        productId: String(product.id),
        skuSnapshot: product.sku,
        nameSnapshot: product.name,
        kindSnapshot: product.kind,
        sizeNameSnapshot: size?.name ?? null,
        doughNameSnapshot: dough?.name ?? null,
        quantity,
        unitPrice,
        discount: 0,
        total: itemTotal,
        createdAt,
      });
      quoteLines.push({
        productId: product.id,
        sku: product.sku,
        quantity,
        unitPrice,
        ingredientsTotal,
        total: itemTotal,
      });
    }

    const hasWelcomeDiscount = index % 5 === 0;
    const discount = hasWelcomeDiscount ? Math.floor(subtotal / 10) : 0;
    const deliveryFee = subtotal >= 200_000 ? 0 : zone.baseFee;
    const total = subtotal - discount + deliveryFee;
    const pricingSnapshot = {
      currency: 'RUB',
      lines: quoteLines,
      subtotal,
      discount,
      deliveryFee,
      total,
      promotionCode: hasWelcomeDiscount ? 'WELCOME10' : null,
      freeDelivery: subtotal >= 200_000,
    };
    quotes.push({
      id: quoteId,
      cartId,
      status: QuoteStatus.CONSUMED,
      subtotal,
      discount,
      deliveryFee,
      total,
      pricingSnapshot,
      expiresAt: addMinutes(createdAt, 15),
      version: 2,
      createdAt: addMinutes(createdAt, -1),
    });
    orders.push({
      id: orderId,
      number,
      customerId: String(customer.id),
      cartId,
      quoteId,
      promotionId: hasWelcomeDiscount ? welcomePromotionId : null,
      status,
      subtotal,
      discount,
      deliveryFee,
      total,
      customerNameSnapshot: `${customer.firstName} ${customer.lastName}`,
      customerPhoneSnapshot: String(customer.phone),
      placedAt: createdAt,
      confirmedAt: path.includes(OrderStatus.CONFIRMED)
        ? addMinutes(createdAt, statusOffsets.CONFIRMED)
        : null,
      completedAt:
        status === OrderStatus.COMPLETED ? addMinutes(createdAt, statusOffsets.COMPLETED) : null,
      cancelledAt:
        status === OrderStatus.CANCELLED || status === OrderStatus.REJECTED ? lastEventAt : null,
      version: path.length,
      createdAt,
      updatedAt: lastEventAt,
    });

    path.forEach((toStatus, pathIndex) => {
      const fromStatus = pathIndex === 0 ? null : (path[pathIndex - 1] ?? null);
      const eventAt = addMinutes(createdAt, statusOffsets[toStatus]);
      const actorId = actorForStatus(
        toStatus,
        String(customer.id),
        String(kitchen.id),
        String(courier.id),
      );
      statusHistory.push({
        id: nextId(),
        orderId,
        fromStatus,
        toStatus,
        changedById: actorId,
        createdAt: eventAt,
      });
      processEvents.push({
        id: nextId(),
        definitionId: processDefinitionId,
        orderId,
        executionId: orderId,
        actorId,
        eventType: 'ORDER_STATUS_CHANGED',
        fromState: fromStatus,
        toState: toStatus,
        payload: { orderNumber: number },
        createdAt: eventAt,
      });
      outboxEvents.push({
        id: nextId(),
        aggregateType: 'Order',
        aggregateId: orderId,
        eventType: `order.${toStatus.toLowerCase()}`,
        payload: { orderId, orderNumber: number, status: toStatus },
        status: ageMinutes > 60 ? OutboxStatus.PUBLISHED : OutboxStatus.PENDING,
        attempts: ageMinutes > 60 ? 1 : 0,
        availableAt: eventAt,
        publishedAt: ageMinutes > 60 ? addMinutes(eventAt, 1) : null,
        createdAt: eventAt,
      });
    });

    const paymentId = nextId();
    const isPaymentFailed = status === OrderStatus.PAYMENT_FAILED;
    const isPending = status === OrderStatus.CREATED || status === OrderStatus.PENDING_PAYMENT;
    const isRefunded = status === OrderStatus.CANCELLED || status === OrderStatus.REJECTED;
    const paymentStatus = isRefunded
      ? PaymentStatus.REFUNDED
      : isPaymentFailed
        ? PaymentStatus.FAILED
        : isPending
          ? PaymentStatus.PENDING
          : PaymentStatus.PAID;
    const paidAt =
      paymentStatus === PaymentStatus.PAID || isRefunded
        ? addMinutes(createdAt, statusOffsets.PENDING_CONFIRMATION)
        : null;
    payments.push({
      id: paymentId,
      orderId,
      amount: total,
      status: paymentStatus,
      provider: 'demo-pay',
      transactionRef: paidAt ? `demo-${number}` : null,
      idempotencyKey: `payment:${number}`,
      paidAt,
      version: isPaymentFailed ? 3 : paidAt ? 3 : 1,
      createdAt: addMinutes(createdAt, 1),
      updatedAt: lastEventAt,
    });
    if (isPaymentFailed) {
      for (let attempt = 1; attempt <= 2; attempt += 1) {
        paymentAttempts.push({
          id: nextId(),
          paymentId,
          attemptNo: attempt,
          amount: total,
          status: PaymentAttemptStatus.FAILED,
          errorCode: 'CARD_DECLINED',
          errorMessage: 'Demo issuer declined the payment.',
          createdAt: addMinutes(createdAt, attempt),
          completedAt: addMinutes(createdAt, attempt + 1),
        });
      }
    } else if (!isPending) {
      paymentAttempts.push({
        id: nextId(),
        paymentId,
        attemptNo: 1,
        amount: total,
        status: PaymentAttemptStatus.SUCCEEDED,
        providerRef: `attempt-${number}`,
        createdAt: addMinutes(createdAt, 1),
        completedAt: addMinutes(createdAt, 3),
      });
    } else if (status === OrderStatus.PENDING_PAYMENT) {
      paymentAttempts.push({
        id: nextId(),
        paymentId,
        attemptNo: 1,
        amount: total,
        status: PaymentAttemptStatus.PENDING,
        createdAt: addMinutes(createdAt, 1),
      });
    }
    if (isRefunded) {
      refunds.push({
        id: nextId(),
        paymentId,
        requestedById: String(adminUsers[0]?.id),
        amount: total,
        reason:
          status === OrderStatus.REJECTED
            ? 'Order rejected after payment.'
            : 'Customer cancellation after payment.',
        status: RefundStatus.SUCCEEDED,
        providerRef: `refund-${number}`,
        createdAt: addMinutes(lastEventAt, 1),
        processedAt: addMinutes(lastEventAt, 2),
      });
    }

    const deliveryStatus =
      status === OrderStatus.COMPLETED
        ? DeliveryStatus.DELIVERED
        : status === OrderStatus.DELIVERING
          ? DeliveryStatus.IN_TRANSIT
          : status === OrderStatus.READY
            ? DeliveryStatus.ASSIGNED
            : status === OrderStatus.CANCELLED || status === OrderStatus.REJECTED
              ? DeliveryStatus.CANCELLED
              : DeliveryStatus.PENDING;
    const hasCourier =
      deliveryStatus === DeliveryStatus.ASSIGNED ||
      deliveryStatus === DeliveryStatus.IN_TRANSIT ||
      deliveryStatus === DeliveryStatus.DELIVERED;
    const predictedReadyAt = addMinutes(createdAt, preparationMinutes);
    const predictedDeliveryMinutes = Math.round((zone.etaMinMinutes + zone.etaMaxMinutes) / 2);
    const predictedDeliveryAt = addMinutes(predictedReadyAt, predictedDeliveryMinutes);
    deliveries.push({
      id: nextId(),
      orderId,
      addressId: String(address.id),
      zoneId: String(zone.id),
      courierId: hasCourier ? String(courier.id) : null,
      status: deliveryStatus,
      fee: deliveryFee,
      addressSnapshot: `${address.street}, ${address.building}, кв. ${address.apartment}`,
      recipientNameSnapshot: `${customer.firstName} ${customer.lastName}`,
      recipientPhoneSnapshot: String(customer.phone),
      estimatedAt: predictedDeliveryAt,
      dispatchedAt:
        deliveryStatus === DeliveryStatus.IN_TRANSIT || deliveryStatus === DeliveryStatus.DELIVERED
          ? addMinutes(createdAt, statusOffsets.DELIVERING)
          : null,
      deliveredAt:
        deliveryStatus === DeliveryStatus.DELIVERED
          ? addMinutes(createdAt, statusOffsets.COMPLETED)
          : null,
      version: hasCourier ? 2 : 1,
      createdAt,
      updatedAt: lastEventAt,
    });

    const hasKitchenTask = (
      [
        OrderStatus.COOKING,
        OrderStatus.QUALITY_CHECK,
        OrderStatus.REQUIRES_RESOLUTION,
        OrderStatus.PACKAGING,
        OrderStatus.READY,
        OrderStatus.DELIVERING,
        OrderStatus.COMPLETED,
      ] as OrderStatus[]
    ).includes(status);
    if (hasKitchenTask) {
      const taskId = nextId();
      const taskStatus =
        status === OrderStatus.COOKING
          ? KitchenTaskStatus.IN_PROGRESS
          : status === OrderStatus.REQUIRES_RESOLUTION
            ? KitchenTaskStatus.PAUSED
            : KitchenTaskStatus.COMPLETED;
      kitchenTasks.push({
        id: taskId,
        orderId,
        resourceId: String(kitchenResources[index % 2]?.id),
        assignedToId: String(kitchen.id),
        status: taskStatus,
        startedAt: addMinutes(createdAt, statusOffsets.COOKING),
        completedAt:
          taskStatus === KitchenTaskStatus.COMPLETED
            ? addMinutes(createdAt, statusOffsets.QUALITY_CHECK)
            : null,
        version: taskStatus === KitchenTaskStatus.COMPLETED ? 3 : 2,
        createdAt: addMinutes(createdAt, statusOffsets.CONFIRMED),
        updatedAt: lastEventAt,
      });
      if (status !== OrderStatus.COOKING) {
        const failed = status === OrderStatus.REQUIRES_RESOLUTION;
        const pending = status === OrderStatus.QUALITY_CHECK;
        qualityChecks.push({
          id: nextId(),
          orderId,
          taskId,
          inspectorId: String(kitchenUsers[(index + 1) % kitchenUsers.length]?.id),
          status: failed
            ? QualityCheckStatus.FAILED
            : pending
              ? QualityCheckStatus.PENDING
              : QualityCheckStatus.PASSED,
          score: pending ? null : failed ? 55 : 88 + Math.floor(random() * 13),
          notes: failed
            ? 'Presentation requires correction.'
            : pending
              ? null
              : 'Temperature and presentation checks passed.',
          createdAt: addMinutes(createdAt, statusOffsets.QUALITY_CHECK),
          checkedAt: pending ? null : addMinutes(createdAt, statusOffsets.QUALITY_CHECK + 2),
        });
      }
    }
    if (status === OrderStatus.REQUIRES_RESOLUTION) {
      problems.push({
        id: nextId(),
        orderId,
        type: ProblemType.QUALITY,
        status: ProblemStatus.OPEN,
        description: 'Проверка качества не пройдена; требуется решение кухни.',
        reportedById: String(kitchen.id),
        createdAt: lastEventAt,
      });
    }

    const notificationId = nextId();
    const notificationStatus =
      ageMinutes < 60
        ? NotificationStatus.PENDING
        : status === OrderStatus.COMPLETED && index % 2 === 0
          ? NotificationStatus.READ
          : NotificationStatus.SENT;
    notifications.push({
      id: notificationId,
      userId: String(customer.id),
      orderId,
      channel: NotificationChannel.IN_APP,
      title: `Заказ ${number}: ${status}`,
      body: `Текущий статус заказа: ${status}.`,
      status: notificationStatus,
      createdAt: lastEventAt,
      readAt: notificationStatus === NotificationStatus.READ ? addMinutes(lastEventAt, 5) : null,
    });
    if (notificationStatus !== NotificationStatus.PENDING) {
      notificationAttempts.push({
        id: nextId(),
        notificationId,
        attemptNo: 1,
        status: DeliveryAttemptStatus.SENT,
        providerMessageId: `notification-${number}`,
        attemptedAt: addMinutes(lastEventAt, 1),
      });
    }

    calculations.push({
      id: nextId(),
      orderId,
      modelVersionId: pricingModelVersionId,
      subtotal,
      discount,
      deliveryFee,
      total,
      input: { cartId, quoteId, lines: quoteLines, zoneCode: zone.code },
      output: pricingSnapshot,
      createdAt: addMinutes(createdAt, -1),
    });
    predictions.push({
      id: nextId(),
      orderId,
      modelVersionId: predictionModelVersionId,
      predictedPrepMinutes: preparationMinutes,
      predictedDeliveryMinutes,
      predictedReadyAt,
      predictedDeliveryAt,
      confidence: Math.round((0.85 + random() * 0.1) * 1000) / 1000,
      features: { itemCount, zoneCode: zone.code, kitchenQueue: index % 6 },
      createdAt,
    });
    auditLogs.push({
      id: nextId(),
      actorId: String(customer.id),
      action: 'ORDER_CREATED',
      entityType: 'Order',
      entityId: orderId,
      after: { number, status: OrderStatus.CREATED, total },
      requestId: `request-${number}`,
      createdAt,
    });
    idempotencyRecords.push({
      id: nextId(),
      scope: 'checkout',
      key: `checkout:${number}`,
      requestHash: createHash('sha256').update(`${cartId}:${quoteId}`).digest('hex'),
      responseStatus: 201,
      responseBody: { orderId, number },
      expiresAt: addMinutes(createdAt, 1440),
      createdAt,
    });
    if (status === OrderStatus.COMPLETED) {
      loyaltyPoints.set(
        String(customer.id),
        (loyaltyPoints.get(String(customer.id)) ?? 0) + Math.floor(total / 10_000),
      );
    }
  }

  const customerProfiles: Prisma.CustomerProfileCreateManyInput[] = customerUsers.map(
    (customer, index) => ({
      userId: String(customer.id),
      loyaltyPoints: loyaltyPoints.get(String(customer.id)) ?? 0,
      marketingConsent: index % 2 === 0,
      createdAt: addMinutes(DEMO_NOW, -200_000),
      updatedAt: DEMO_NOW,
    }),
  );

  if (
    pizzas.length < 25 ||
    drinks.length < 10 ||
    snacks.length < 10 ||
    desserts.length < 5 ||
    combos.length < 5
  ) {
    throw new Error('Catalog minimums were not met.');
  }
  if (ingredients.length < 20 || orders.length !== 200 || orderItems.length < 300) {
    throw new Error('Order/catalog data minimums were not met.');
  }

  await transaction.user.createMany({ data: users });
  await transaction.customerProfile.createMany({ data: customerProfiles });
  await transaction.productCategory.createMany({ data: categories });
  await transaction.product.createMany({ data: products });
  await transaction.pizzaSize.createMany({ data: pizzaSizes });
  await transaction.doughType.createMany({ data: doughTypes });
  await transaction.ingredient.createMany({ data: ingredients });
  await transaction.productIngredient.createMany({ data: productIngredients });
  await transaction.combo.createMany({ data: comboRows });
  await transaction.comboItem.createMany({ data: comboItems });
  await transaction.promotion.createMany({ data: promotions });
  await transaction.pricingRule.createMany({ data: pricingRules });
  await transaction.deliveryZone.createMany({ data: zones });
  await transaction.deliveryAddress.createMany({ data: addresses });
  await transaction.courier.createMany({ data: couriers });
  await transaction.kitchenResource.createMany({ data: kitchenResources });
  await transaction.mathematicalModelConfiguration.createMany({ data: modelConfigurations });
  await transaction.modelVersion.createMany({ data: modelVersions });
  await transaction.businessProcessDefinition.createMany({ data: processDefinitions });
  await transaction.cart.createMany({ data: carts });
  await transaction.cartItem.createMany({ data: cartItems });
  await transaction.cartItemOption.createMany({ data: cartOptions });
  await transaction.checkoutQuote.createMany({ data: quotes });
  await transaction.order.createMany({ data: orders });
  await transaction.orderItem.createMany({ data: orderItems });
  await transaction.orderItemIngredient.createMany({ data: orderItemIngredients });
  await transaction.orderStatusHistory.createMany({ data: statusHistory });
  await transaction.orderProblem.createMany({ data: problems });
  await transaction.payment.createMany({ data: payments });
  await transaction.paymentAttempt.createMany({ data: paymentAttempts });
  await transaction.refund.createMany({ data: refunds });
  await transaction.delivery.createMany({ data: deliveries });
  await transaction.kitchenTask.createMany({ data: kitchenTasks });
  await transaction.qualityCheck.createMany({ data: qualityChecks });
  await transaction.notification.createMany({ data: notifications });
  await transaction.notificationDeliveryAttempt.createMany({ data: notificationAttempts });
  await transaction.orderCalculationSnapshot.createMany({ data: calculations });
  await transaction.orderTimePrediction.createMany({ data: predictions });
  await transaction.processExecutionEvent.createMany({ data: processEvents });
  await transaction.auditLog.createMany({ data: auditLogs });
  await transaction.idempotencyRecord.createMany({ data: idempotencyRecords });
  await transaction.outboxEvent.createMany({ data: outboxEvents });

  return {
    users: users.length,
    products: products.length,
    orders: orders.length,
    orderItems: orderItems.length,
    payments: payments.length,
    notifications: notifications.length,
  };
}

async function verifySeed(transaction: Prisma.TransactionClient): Promise<void> {
  const orders = await transaction.order.findMany({
    include: {
      items: true,
      payment: { include: { refunds: true } },
      quote: true,
      calculationSnapshot: true,
      statusHistory: true,
    },
  });
  if (orders.length !== 200) throw new Error(`Expected 200 orders, found ${orders.length}.`);

  for (const order of orders) {
    const itemSubtotal = order.items.reduce((sum, item) => sum + item.total, 0);
    if (itemSubtotal !== order.subtotal) {
      throw new Error(`Subtotal mismatch for ${order.number}.`);
    }
    if (order.total !== order.subtotal - order.discount + order.deliveryFee) {
      throw new Error(`Total mismatch for ${order.number}.`);
    }
    if (
      order.quote.subtotal !== order.subtotal ||
      order.quote.discount !== order.discount ||
      order.quote.deliveryFee !== order.deliveryFee ||
      order.quote.total !== order.total
    ) {
      throw new Error(`Quote mismatch for ${order.number}.`);
    }
    if (!order.payment || order.payment.amount !== order.total) {
      throw new Error(`Payment mismatch for ${order.number}.`);
    }
    if (
      !order.calculationSnapshot ||
      order.calculationSnapshot.total !== order.total ||
      order.calculationSnapshot.subtotal !== order.subtotal
    ) {
      throw new Error(`Calculation mismatch for ${order.number}.`);
    }
    const lastHistory = order.statusHistory.reduce((latest, row) =>
      row.createdAt > latest.createdAt ? row : latest,
    );
    if (lastHistory.toStatus !== order.status) {
      throw new Error(`Status history mismatch for ${order.number}.`);
    }
    if (order.status === OrderStatus.COMPLETED && order.payment.status !== PaymentStatus.PAID) {
      throw new Error(`Completed order is not paid: ${order.number}.`);
    }
    if (
      (order.status === OrderStatus.CANCELLED || order.status === OrderStatus.REJECTED) &&
      (order.payment.status !== PaymentStatus.REFUNDED ||
        order.payment.refunds.length !== 1 ||
        order.payment.refunds[0]?.amount !== order.total)
    ) {
      throw new Error(`Refund mismatch for ${order.number}.`);
    }
  }

  const [pizzaCount, drinkCount, snackCount, dessertCount, comboCount, itemCount] =
    await Promise.all([
      transaction.product.count({ where: { kind: ProductKind.PIZZA } }),
      transaction.product.count({ where: { kind: ProductKind.DRINK } }),
      transaction.product.count({ where: { kind: ProductKind.SNACK } }),
      transaction.product.count({ where: { kind: ProductKind.DESSERT } }),
      transaction.product.count({ where: { kind: ProductKind.COMBO } }),
      transaction.orderItem.count(),
    ]);
  if (
    pizzaCount < 25 ||
    drinkCount < 10 ||
    snackCount < 10 ||
    dessertCount < 5 ||
    comboCount < 5 ||
    itemCount < 300
  ) {
    throw new Error('Persisted demo data does not meet catalog/order minimums.');
  }
}

async function main(): Promise<void> {
  assertSafeDemoRun();
  const prisma = new PrismaClient();
  try {
    const passwordHash = await argon2.hash(DEMO_PASSWORD, {
      type: argon2.argon2id,
      memoryCost: 19_456,
      timeCost: 2,
      parallelism: 1,
    });
    const result = await prisma.$transaction(
      async (transaction) => {
        await resetDemoData(transaction);
        const seedResult = await seedDemoData(transaction, passwordHash);
        await verifySeed(transaction);
        return seedResult;
      },
      { maxWait: 10_000, timeout: 120_000 },
    );
    console.log(`Demo seed committed: ${JSON.stringify(result)}`);
    console.log(`Demo accounts: ${DEMO_EMAILS.join(', ')}`);
  } finally {
    await prisma.$disconnect();
  }
}

await main();
