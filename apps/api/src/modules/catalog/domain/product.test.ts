import { describe, expect, it } from 'vitest';
import { Dessert, Drink, Pizza, Product, Snack } from './product.js';

const pizza = (): Pizza =>
  new Pizza({
    id: 'pizza-1',
    name: 'Margherita',
    description: 'Classic pizza',
    basePriceMinor: 49_900,
    ingredients: ['dough', 'tomato', 'mozzarella'],
    size: 'MEDIUM',
    dough: 'THIN',
    bakeMinutes: 12,
  });

const drink = (): Drink =>
  new Drink({
    id: 'drink-1',
    name: 'Cola',
    description: 'Cold soda',
    basePriceMinor: 12_000,
    ingredients: ['water', 'cola syrup'],
    volumeMillilitres: 500,
    servingTemperature: 'COLD',
    carbonated: true,
  });

const snack = (): Snack =>
  new Snack({
    id: 'snack-1',
    name: 'Fries',
    description: 'Potato fries',
    basePriceMinor: 15_000,
    ingredients: ['potato'],
    portionGrams: 150,
    heatingRequired: true,
    heatingMinutes: 4,
  });

const dessert = (): Dessert =>
  new Dessert({
    id: 'dessert-1',
    name: 'Cheesecake',
    description: 'Cream cake',
    basePriceMinor: 22_000,
    ingredients: ['cream cheese'],
    portionGrams: 120,
    requiresRefrigeration: true,
  });

describe('Product hierarchy', () => {
  it('uses real subclasses polymorphically and routes fulfillment by product type', () => {
    const products: Product[] = [pizza(), drink(), snack(), dessert()];

    expect(products.map((product) => product.productType)).toEqual([
      'PIZZA',
      'DRINK',
      'SNACK',
      'DESSERT',
    ]);
    expect(products.map((product) => product.fulfillment.station)).toEqual([
      'OVEN',
      'DRINKS',
      'KITCHEN',
      'DESSERTS',
    ]);
    expect(products[0]).toBeInstanceOf(Pizza);
    expect(products[0]?.priceMinor).toBe(49_900);
    expect(pizza().fulfillment.instructions).toContain('12 minutes');
    expect(drink().fulfillment.instructions).toContain('carbonated');
  });

  it('applies snack and dessert type-specific fulfillment rules', () => {
    const coldSnack = new Snack({
      id: 'snack-cold',
      name: 'Breadsticks',
      description: 'Packed breadsticks',
      basePriceMinor: 9000,
      ingredients: ['flour'],
      portionGrams: 80,
      heatingRequired: false,
    });
    const roomTemperatureDessert = new Dessert({
      id: 'dessert-2',
      name: 'Cookie',
      description: 'Chocolate cookie',
      basePriceMinor: 5000,
      ingredients: ['flour', 'chocolate'],
      portionGrams: 60,
      requiresRefrigeration: false,
    });

    expect(coldSnack.fulfillment.station).toBe('PACKING');
    expect(coldSnack.fulfillment.instructions).toContain('without heating');
    expect(roomTemperatureDessert.fulfillment.instructions).toContain('room temperature');
  });

  it('validates shared money fields and each subclass configuration', () => {
    expect(
      () =>
        new Pizza({
          id: 'bad',
          name: 'Bad',
          description: 'Bad price',
          basePriceMinor: 10.5,
          ingredients: ['dough'],
          size: 'SMALL',
          dough: 'CLASSIC',
          bakeMinutes: 10,
        }),
    ).toThrow(/safe integer/);
    expect(
      () =>
        new Pizza({
          id: 'bad',
          name: 'Bad',
          description: 'Bad bake time',
          basePriceMinor: 1000,
          ingredients: ['dough'],
          size: 'SMALL',
          dough: 'CLASSIC',
          bakeMinutes: 0,
        }),
    ).toThrow(/bakeMinutes/);
    expect(
      () =>
        new Drink({
          id: 'bad',
          name: 'Bad',
          description: 'Bad volume',
          basePriceMinor: 1000,
          ingredients: [],
          volumeMillilitres: 0,
          servingTemperature: 'COLD',
          carbonated: false,
        }),
    ).toThrow(/volumeMillilitres/);
    expect(
      () =>
        new Snack({
          id: 'bad',
          name: 'Bad',
          description: 'Missing heating time',
          basePriceMinor: 1000,
          ingredients: [],
          portionGrams: 100,
          heatingRequired: true,
        }),
    ).toThrow(/heatingMinutes/);
    expect(
      () =>
        new Dessert({
          id: 'bad',
          name: 'Bad',
          description: 'Bad portion',
          basePriceMinor: 1000,
          ingredients: [],
          portionGrams: -1,
          requiresRefrigeration: false,
        }),
    ).toThrow(/portionGrams/);
  });
});
