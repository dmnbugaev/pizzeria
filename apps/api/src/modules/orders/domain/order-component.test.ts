import { describe, expect, it } from 'vitest';
import { Drink, Pizza, Snack } from '../../catalog/domain/product.js';
import { ComboProduct, SingleProduct, calculateOrderPriceMinor } from './order-component.js';

const pizza = (): Pizza =>
  new Pizza({
    id: 'pizza',
    name: 'Pizza',
    description: 'Pizza',
    basePriceMinor: 50_000,
    ingredients: ['dough', 'mozzarella'],
    size: 'MEDIUM',
    dough: 'CLASSIC',
    bakeMinutes: 10,
  });

const drink = (): Drink =>
  new Drink({
    id: 'drink',
    name: 'Drink',
    description: 'Drink',
    basePriceMinor: 10_000,
    ingredients: ['water'],
    volumeMillilitres: 330,
    servingTemperature: 'COLD',
    carbonated: false,
  });

const snack = (): Snack =>
  new Snack({
    id: 'snack',
    name: 'Snack',
    description: 'Snack',
    basePriceMinor: 8_000,
    ingredients: ['potato'],
    portionGrams: 100,
    heatingRequired: false,
  });

describe('OrderComponent composite', () => {
  it('supports nested combos and uses only the outer fixed price without double counting', () => {
    const pizzaLeaf = new SingleProduct({ id: 'pizza-line', product: pizza(), quantity: 2 });
    const drinkLeaf = new SingleProduct({ id: 'drink-line', product: drink() });
    const snackLeaf = new SingleProduct({ id: 'snack-line', product: snack(), quantity: 3 });
    const inner = new ComboProduct({
      id: 'inner',
      name: 'Pizza and drink',
      fixedPriceMinor: 30_000,
      children: [pizzaLeaf, drinkLeaf],
    });
    const outer = new ComboProduct({
      id: 'outer',
      name: 'Family combo',
      fixedPriceMinor: 55_000,
      children: [inner, snackLeaf],
    });

    expect(pizzaLeaf.totalPriceMinor).toBe(100_000);
    expect(inner.totalPriceMinor).toBe(30_000);
    expect(outer.totalPriceMinor).toBe(55_000);
    expect(
      calculateOrderPriceMinor([outer, new SingleProduct({ id: 'extra-drink', product: drink() })]),
    ).toBe(65_000);
  });

  it('aggregates nested ingredients and kitchen requirements through the iterator', () => {
    const composite = new ComboProduct({
      id: 'combo',
      name: 'Combo',
      fixedPriceMinor: 1,
      children: [
        new SingleProduct({ id: 'pizza-line', product: pizza(), quantity: 2 }),
        new ComboProduct({
          id: 'nested',
          name: 'Nested',
          fixedPriceMinor: 1,
          children: [
            new SingleProduct({ id: 'drink-line', product: drink() }),
            new SingleProduct({ id: 'snack-line', product: snack(), quantity: 3 }),
          ],
        }),
      ],
    });

    expect(composite.aggregateIngredients()).toEqual([
      { name: 'dough', quantity: 2 },
      { name: 'mozzarella', quantity: 2 },
      { name: 'water', quantity: 1 },
      { name: 'potato', quantity: 3 },
    ]);
    expect(
      composite.getKitchenTasks().map((task) => ({
        productId: task.productId,
        station: task.station,
        quantity: task.quantity,
      })),
    ).toEqual([
      { productId: 'pizza', station: 'OVEN', quantity: 2 },
      { productId: 'drink', station: 'DRINKS', quantity: 1 },
      { productId: 'snack', station: 'PACKING', quantity: 3 },
    ]);
  });

  it('prevents direct and indirect cycles', () => {
    const parent = new ComboProduct({ id: 'parent', name: 'Parent', fixedPriceMinor: 100 });
    const child = new ComboProduct({ id: 'child', name: 'Child', fixedPriceMinor: 100 });
    parent.add(child);

    expect(() => parent.add(parent)).toThrow(/cycle/);
    expect(() => child.add(parent)).toThrow(/cycle/);
  });

  it('handles an empty composite and validates leaf quantities', () => {
    const empty = new ComboProduct({ id: 'empty', name: 'Empty', fixedPriceMinor: 250 });

    expect(empty.totalPriceMinor).toBe(250);
    expect(empty.aggregateIngredients()).toEqual([]);
    expect(empty.getKitchenTasks()).toEqual([]);
    expect(empty.description).toBe('Empty (empty)');
    expect(() => new SingleProduct({ id: 'bad', product: drink(), quantity: 0 })).toThrow(
      /quantity/,
    );
  });
});
