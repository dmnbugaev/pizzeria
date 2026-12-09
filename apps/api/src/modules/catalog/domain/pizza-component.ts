import type { PizzaDough, PizzaSize } from './product.js';

export interface PizzaBuildConfig {
  readonly size: PizzaSize;
  readonly dough: PizzaDough;
  readonly toppings: readonly string[];
  readonly sauces: readonly string[];
  readonly extraCheesePortions: number;
}

export interface BasePizzaConfig {
  readonly name: string;
  readonly size: PizzaSize;
  readonly dough: PizzaDough;
  readonly basePriceMinor: number;
  readonly ingredients: readonly string[];
  readonly sauces?: readonly string[];
}

function assertPrice(priceMinor: number): void {
  if (!Number.isSafeInteger(priceMinor) || priceMinor < 0) {
    throw new RangeError('Pizza prices must be non-negative safe integers (kopecks)');
  }
}

function assertLabel(value: string, field: string): void {
  if (value.trim().length === 0) {
    throw new Error(`${field} must not be empty`);
  }
}

function appendUnique(values: readonly string[], value: string): readonly string[] {
  return values.includes(value) ? values : Object.freeze([...values, value]);
}

function freezeConfig(config: PizzaBuildConfig): PizzaBuildConfig {
  return Object.freeze({
    ...config,
    toppings: Object.freeze([...config.toppings]),
    sauces: Object.freeze([...config.sauces]),
  });
}

/** Component in the Decorator pattern. All returned prices remain integer kopecks. */
export abstract class PizzaComponent {
  public abstract get description(): string;

  public abstract get ingredients(): readonly string[];

  public abstract get priceMinor(): number;

  public abstract get config(): PizzaBuildConfig;
}

export class BasePizza extends PizzaComponent {
  private readonly baseConfig: Readonly<BasePizzaConfig>;

  public constructor(config: BasePizzaConfig) {
    super();
    assertLabel(config.name, 'name');
    assertPrice(config.basePriceMinor);
    if (config.ingredients.length === 0) {
      throw new Error('Base pizza must contain at least one ingredient');
    }
    for (const ingredient of config.ingredients) {
      assertLabel(ingredient, 'ingredient');
    }

    this.baseConfig = Object.freeze({
      ...config,
      ingredients: Object.freeze([...config.ingredients]),
      sauces: Object.freeze([...(config.sauces ?? [])]),
    });
  }

  public override get description(): string {
    return this.baseConfig.name;
  }

  public override get ingredients(): readonly string[] {
    return this.baseConfig.ingredients;
  }

  public override get priceMinor(): number {
    return this.baseConfig.basePriceMinor;
  }

  public override get config(): PizzaBuildConfig {
    return freezeConfig({
      size: this.baseConfig.size,
      dough: this.baseConfig.dough,
      toppings: [],
      sauces: this.baseConfig.sauces ?? [],
      extraCheesePortions: 0,
    });
  }
}

/** Base decorator keeps the wrapped component and provides delegation by default. */
export abstract class PizzaDecorator extends PizzaComponent {
  protected constructor(
    protected readonly component: PizzaComponent,
    protected readonly additionPriceMinor: number,
  ) {
    super();
    assertPrice(additionPriceMinor);
  }

  public override get description(): string {
    return this.component.description;
  }

  public override get ingredients(): readonly string[] {
    return this.component.ingredients;
  }

  public override get priceMinor(): number {
    const total = this.component.priceMinor + this.additionPriceMinor;
    assertPrice(total);
    return total;
  }

  public override get config(): PizzaBuildConfig {
    return this.component.config;
  }
}

abstract class ToppingDecorator extends PizzaDecorator {
  protected constructor(
    component: PizzaComponent,
    additionPriceMinor: number,
    private readonly topping: string,
    private readonly descriptionPart: string,
  ) {
    super(component, additionPriceMinor);
  }

  public override get description(): string {
    return `${this.component.description}, ${this.descriptionPart}`;
  }

  public override get ingredients(): readonly string[] {
    return appendUnique(this.component.ingredients, this.topping);
  }

  public override get config(): PizzaBuildConfig {
    return freezeConfig({
      ...this.component.config,
      toppings: appendUnique(this.component.config.toppings, this.topping),
    });
  }
}

export class ExtraCheeseDecorator extends ToppingDecorator {
  public constructor(component: PizzaComponent, additionPriceMinor: number) {
    super(component, additionPriceMinor, 'mozzarella', 'extra cheese');
  }

  public override get config(): PizzaBuildConfig {
    const parentConfig = super.config;
    return freezeConfig({
      ...parentConfig,
      extraCheesePortions: parentConfig.extraCheesePortions + 1,
    });
  }
}

export class MushroomDecorator extends ToppingDecorator {
  public constructor(component: PizzaComponent, additionPriceMinor: number) {
    super(component, additionPriceMinor, 'mushrooms', 'mushrooms');
  }
}

export class PepperoniDecorator extends ToppingDecorator {
  public constructor(component: PizzaComponent, additionPriceMinor: number) {
    super(component, additionPriceMinor, 'pepperoni', 'pepperoni');
  }
}

export class AdditionalIngredientDecorator extends PizzaDecorator {
  constructor(component: PizzaComponent, private readonly ingredient: string, additionPriceMinor: number) {
    super(component, additionPriceMinor);
    assertLabel(ingredient, 'ingredient');
  }
  override get description(): string { return `${this.component.description}, ${this.ingredient}`; }
  override get ingredients(): readonly string[] { return appendUnique(this.component.ingredients, this.ingredient); }
  override get config(): PizzaBuildConfig {
    return freezeConfig({ ...this.component.config, toppings: appendUnique(this.component.config.toppings, this.ingredient) });
  }
}

export class SauceDecorator extends PizzaDecorator {
  private readonly sauce: string;

  public constructor(component: PizzaComponent, sauce: string, additionPriceMinor: number) {
    super(component, additionPriceMinor);
    assertLabel(sauce, 'sauce');
    this.sauce = sauce.trim();
  }

  public override get description(): string {
    return `${this.component.description}, ${this.sauce} sauce`;
  }

  public override get ingredients(): readonly string[] {
    return appendUnique(this.component.ingredients, `${this.sauce} sauce`);
  }

  public override get config(): PizzaBuildConfig {
    return freezeConfig({
      ...this.component.config,
      sauces: appendUnique(this.component.config.sauces, this.sauce),
    });
  }
}
