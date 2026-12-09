export type ProductType = 'PIZZA' | 'DRINK' | 'SNACK' | 'DESSERT';

export type FulfillmentStation = 'OVEN' | 'DRINKS' | 'KITCHEN' | 'PACKING' | 'DESSERTS';

export interface ProductFulfillment {
  readonly station: FulfillmentStation;
  readonly instructions: string;
}

export interface ProductConfig {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly basePriceMinor: number;
  readonly ingredients: readonly string[];
}

export type PizzaSize = 'SMALL' | 'MEDIUM' | 'LARGE';
export type PizzaDough = 'THIN' | 'CLASSIC' | 'THICK';

export interface PizzaConfig extends ProductConfig {
  readonly size: PizzaSize;
  readonly dough: PizzaDough;
  readonly bakeMinutes: number;
}

export interface DrinkConfig extends ProductConfig {
  readonly volumeMillilitres: number;
  readonly servingTemperature: 'HOT' | 'COLD';
  readonly carbonated: boolean;
}

export interface SnackConfig extends ProductConfig {
  readonly portionGrams: number;
  readonly heatingRequired: boolean;
  readonly heatingMinutes?: number;
}

export interface DessertConfig extends ProductConfig {
  readonly portionGrams: number;
  readonly requiresRefrigeration: boolean;
}

function assertPositiveInteger(value: number, field: string): void {
  if (!Number.isInteger(value) || value <= 0) {
    throw new RangeError(`${field} must be a positive integer`);
  }
}

function assertPrice(priceMinor: number): void {
  if (!Number.isSafeInteger(priceMinor) || priceMinor < 0) {
    throw new RangeError('basePriceMinor must be a non-negative safe integer');
  }
}

function assertNonEmpty(value: string, field: string): void {
  if (value.trim().length === 0) {
    throw new Error(`${field} must not be empty`);
  }
}

/**
 * Base abstraction for sellable catalog products.
 * Prices are integer kopecks; subclasses own validation and kitchen/bar routing.
 */
export abstract class Product<TConfig extends ProductConfig = ProductConfig> {
  protected readonly config: TConfig;

  protected constructor(config: TConfig) {
    assertNonEmpty(config.id, 'id');
    assertNonEmpty(config.name, 'name');
    assertNonEmpty(config.description, 'description');
    assertPrice(config.basePriceMinor);

    for (const ingredient of config.ingredients) {
      assertNonEmpty(ingredient, 'ingredient');
    }

    this.config = Object.freeze({
      ...config,
      ingredients: Object.freeze([...config.ingredients]),
    });
  }

  public abstract get productType(): ProductType;

  public abstract get fulfillment(): ProductFulfillment;

  public get id(): string {
    return this.config.id;
  }

  public get name(): string {
    return this.config.name;
  }

  public get description(): string {
    return this.config.description;
  }

  public get priceMinor(): number {
    return this.config.basePriceMinor;
  }

  public get ingredients(): readonly string[] {
    return this.config.ingredients;
  }
}

export class Pizza extends Product<PizzaConfig> {
  public constructor(config: PizzaConfig) {
    super(config);
    assertPositiveInteger(config.bakeMinutes, 'bakeMinutes');
    if (config.ingredients.length === 0) {
      throw new Error('Pizza must contain at least one ingredient');
    }
  }

  public override get productType(): 'PIZZA' {
    return 'PIZZA';
  }

  public override get fulfillment(): ProductFulfillment {
    return Object.freeze({
      station: 'OVEN',
      instructions: `Bake ${this.config.size.toLowerCase()} ${this.config.dough.toLowerCase()} pizza for ${this.config.bakeMinutes} minutes`,
    });
  }

  public get size(): PizzaSize {
    return this.config.size;
  }

  public get dough(): PizzaDough {
    return this.config.dough;
  }
}

export class Drink extends Product<DrinkConfig> {
  public constructor(config: DrinkConfig) {
    super(config);
    assertPositiveInteger(config.volumeMillilitres, 'volumeMillilitres');
  }

  public override get productType(): 'DRINK' {
    return 'DRINK';
  }

  public override get fulfillment(): ProductFulfillment {
    return Object.freeze({
      station: 'DRINKS',
      instructions: `Serve ${this.config.volumeMillilitres} ml ${this.config.servingTemperature.toLowerCase()}${this.config.carbonated ? ', carbonated' : ''}`,
    });
  }
}

export class Snack extends Product<SnackConfig> {
  public constructor(config: SnackConfig) {
    super(config);
    assertPositiveInteger(config.portionGrams, 'portionGrams');
    if (
      config.heatingRequired &&
      (config.heatingMinutes === undefined || config.heatingMinutes <= 0)
    ) {
      throw new Error('heatingMinutes is required when heatingRequired is true');
    }
    if (config.heatingMinutes !== undefined) {
      assertPositiveInteger(config.heatingMinutes, 'heatingMinutes');
    }
  }

  public override get productType(): 'SNACK' {
    return 'SNACK';
  }

  public override get fulfillment(): ProductFulfillment {
    if (this.config.heatingRequired) {
      return Object.freeze({
        station: 'KITCHEN',
        instructions: `Heat ${this.config.portionGrams} g portion for ${this.config.heatingMinutes ?? 0} minutes`,
      });
    }

    return Object.freeze({
      station: 'PACKING',
      instructions: `Pack ${this.config.portionGrams} g portion without heating`,
    });
  }
}

export class Dessert extends Product<DessertConfig> {
  public constructor(config: DessertConfig) {
    super(config);
    assertPositiveInteger(config.portionGrams, 'portionGrams');
  }

  public override get productType(): 'DESSERT' {
    return 'DESSERT';
  }

  public override get fulfillment(): ProductFulfillment {
    return Object.freeze({
      station: 'DESSERTS',
      instructions: this.config.requiresRefrigeration
        ? `Take ${this.config.portionGrams} g portion from refrigeration`
        : `Serve ${this.config.portionGrams} g portion at room temperature`,
    });
  }
}
