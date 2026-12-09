import type { FulfillmentStation, Product } from '../../catalog/domain/product.js';
import { OrderComponentIterator } from './order-component.iterator.js';

export interface IngredientQuantity {
  readonly name: string;
  readonly quantity: number;
}

export interface KitchenTask {
  readonly productId: string;
  readonly productName: string;
  readonly station: FulfillmentStation;
  readonly instructions: string;
  readonly quantity: number;
}

function assertId(id: string): void {
  if (id.trim().length === 0) {
    throw new Error('Order component id must not be empty');
  }
}

function assertPrice(priceMinor: number, field: string): void {
  if (!Number.isSafeInteger(priceMinor) || priceMinor < 0) {
    throw new RangeError(`${field} must be a non-negative safe integer`);
  }
}

function assertSafeResult(value: number, field: string): number {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`${field} exceeds the safe integer range`);
  }
  return value;
}

/** Common Composite API with shared iterator-based aggregations. */
export abstract class OrderComponent {
  public abstract get id(): string;

  public abstract get description(): string;

  public abstract get totalPriceMinor(): number;

  public abstract get isComposite(): boolean;

  public abstract contains(target: OrderComponent): boolean;

  public get children(): readonly OrderComponent[] {
    return Object.freeze([]);
  }

  public createIterator(): OrderComponentIterator {
    return new OrderComponentIterator(this);
  }

  public [Symbol.iterator](): OrderComponentIterator {
    return this.createIterator();
  }

  /** Aggregates quantities across leaves; fixed combo prices do not affect ingredients. */
  public aggregateIngredients(): readonly IngredientQuantity[] {
    const totals = new Map<string, number>();

    for (const component of this.createIterator()) {
      if (!(component instanceof SingleProduct)) {
        continue;
      }
      for (const ingredient of component.product.ingredients) {
        const quantity = (totals.get(ingredient) ?? 0) + component.quantity;
        totals.set(ingredient, assertSafeResult(quantity, 'Ingredient quantity'));
      }
    }

    return Object.freeze(
      [...totals.entries()].map(([name, quantity]) => Object.freeze({ name, quantity })),
    );
  }

  /** Builds executable kitchen/bar tasks from every leaf in traversal order. */
  public getKitchenTasks(): readonly KitchenTask[] {
    const tasks = new Map<string, { task: KitchenTask; quantity: number }>();

    for (const component of this.createIterator()) {
      if (!(component instanceof SingleProduct)) {
        continue;
      }

      const fulfillment = component.product.fulfillment;
      const key = `${component.product.id}\u0000${fulfillment.station}\u0000${fulfillment.instructions}`;
      const existing = tasks.get(key);
      if (existing !== undefined) {
        existing.quantity = assertSafeResult(
          existing.quantity + component.quantity,
          'Kitchen task quantity',
        );
        continue;
      }

      tasks.set(key, {
        task: {
          productId: component.product.id,
          productName: component.product.name,
          station: fulfillment.station,
          instructions: fulfillment.instructions,
          quantity: component.quantity,
        },
        quantity: component.quantity,
      });
    }

    return Object.freeze(
      [...tasks.values()].map(({ task, quantity }) => Object.freeze({ ...task, quantity })),
    );
  }
}

export interface SingleProductConfig {
  readonly id: string;
  readonly product: Product;
  readonly quantity?: number;
}

export class SingleProduct extends OrderComponent {
  private readonly itemId: string;
  public readonly product: Product;
  public readonly quantity: number;

  public constructor(config: SingleProductConfig) {
    super();
    assertId(config.id);
    const quantity = config.quantity ?? 1;
    if (!Number.isSafeInteger(quantity) || quantity <= 0) {
      throw new RangeError('quantity must be a positive safe integer');
    }

    this.itemId = config.id;
    this.product = config.product;
    this.quantity = quantity;
  }

  public override get id(): string {
    return this.itemId;
  }

  public override get description(): string {
    return `${this.quantity} × ${this.product.name}`;
  }

  public override get totalPriceMinor(): number {
    return assertSafeResult(this.product.priceMinor * this.quantity, 'Order item price');
  }

  public override get isComposite(): false {
    return false;
  }

  public override contains(target: OrderComponent): boolean {
    return this === target;
  }
}

export interface ComboProductConfig {
  readonly id: string;
  readonly name: string;
  readonly fixedPriceMinor: number;
  readonly children?: readonly OrderComponent[];
}

export class ComboProduct extends OrderComponent {
  private readonly comboId: string;
  private readonly name: string;
  private readonly comboPriceMinor: number;
  private readonly items: OrderComponent[] = [];

  public constructor(config: ComboProductConfig) {
    super();
    assertId(config.id);
    if (config.name.trim().length === 0) {
      throw new Error('Combo name must not be empty');
    }
    assertPrice(config.fixedPriceMinor, 'fixedPriceMinor');

    this.comboId = config.id;
    this.name = config.name;
    this.comboPriceMinor = config.fixedPriceMinor;
    for (const child of config.children ?? []) {
      this.add(child);
    }
  }

  public override get id(): string {
    return this.comboId;
  }

  public override get description(): string {
    if (this.items.length === 0) {
      return `${this.name} (empty)`;
    }
    return `${this.name}: ${this.items.map((item) => item.description).join(' + ')}`;
  }

  /** A combo is a pricing boundary: descendants are never charged a second time. */
  public override get totalPriceMinor(): number {
    return this.comboPriceMinor;
  }

  public override get isComposite(): true {
    return true;
  }

  public override get children(): readonly OrderComponent[] {
    return Object.freeze([...this.items]);
  }

  public add(component: OrderComponent): this {
    if (component === this || component.contains(this)) {
      throw new Error('Order component cycle detected');
    }
    this.items.push(component);
    return this;
  }

  public override contains(target: OrderComponent): boolean {
    const pending: OrderComponent[] = [this];
    const visited = new Set<OrderComponent>();

    while (pending.length > 0) {
      const current = pending.pop();
      if (current === undefined || visited.has(current)) {
        continue;
      }
      if (current === target) {
        return true;
      }
      visited.add(current);
      pending.push(...current.children);
    }

    return false;
  }
}

/** Calculates a multi-root order while preserving each combo's pricing boundary. */
export function calculateOrderPriceMinor(components: readonly OrderComponent[]): number {
  let total = 0;
  for (const component of components) {
    total = assertSafeResult(total + component.totalPriceMinor, 'Order price');
  }
  return total;
}
