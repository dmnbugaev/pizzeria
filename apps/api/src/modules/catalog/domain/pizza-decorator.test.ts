import { describe, expect, it } from 'vitest';
import {
  BasePizza,
  ExtraCheeseDecorator,
  MushroomDecorator,
  PepperoniDecorator,
  SauceDecorator,
  type PizzaComponent,
} from './pizza-component.js';

const base = (): BasePizza =>
  new BasePizza({
    name: 'Margherita',
    size: 'LARGE',
    dough: 'THIN',
    basePriceMinor: 49_900,
    ingredients: ['dough', 'tomato', 'mozzarella'],
  });

describe('Pizza decorators', () => {
  it('stacks description, ingredients, configuration and database-provided prices', () => {
    let pizza: PizzaComponent = base();
    pizza = new ExtraCheeseDecorator(pizza, 3_500);
    pizza = new MushroomDecorator(pizza, 4_200);
    pizza = new PepperoniDecorator(pizza, 5_300);
    pizza = new SauceDecorator(pizza, 'BBQ', 1_500);

    expect(pizza.description).toBe('Margherita, extra cheese, mushrooms, pepperoni, BBQ sauce');
    expect(pizza.priceMinor).toBe(64_400);
    expect(pizza.ingredients).toEqual([
      'dough',
      'tomato',
      'mozzarella',
      'mushrooms',
      'pepperoni',
      'BBQ sauce',
    ]);
    expect(pizza.config).toEqual({
      size: 'LARGE',
      dough: 'THIN',
      toppings: ['mozzarella', 'mushrooms', 'pepperoni'],
      sauces: ['BBQ'],
      extraCheesePortions: 1,
    });
  });

  it('supports repeated decorators without duplicate ingredients', () => {
    const pizza = new ExtraCheeseDecorator(new ExtraCheeseDecorator(base(), 1_000), 1_200);

    expect(pizza.priceMinor).toBe(52_100);
    expect(pizza.ingredients.filter((ingredient) => ingredient === 'mozzarella')).toHaveLength(1);
    expect(pizza.config.extraCheesePortions).toBe(2);
    expect(pizza.config.toppings).toEqual(['mozzarella']);
  });

  it('rejects non-integer or negative prices and empty sauce names', () => {
    expect(() => new MushroomDecorator(base(), 1.25)).toThrow(/safe integers/);
    expect(() => new PepperoniDecorator(base(), -100)).toThrow(/safe integers/);
    expect(() => new SauceDecorator(base(), ' ', 100)).toThrow(/sauce/);
    const expensivePizza = new BasePizza({
      name: 'Expensive',
      size: 'SMALL',
      dough: 'CLASSIC',
      basePriceMinor: Number.MAX_SAFE_INTEGER,
      ingredients: ['dough'],
    });
    expect(() => new MushroomDecorator(expensivePizza, 1).priceMinor).toThrow(/safe integers/);
    expect(
      () =>
        new BasePizza({
          name: 'Invalid',
          size: 'SMALL',
          dough: 'CLASSIC',
          basePriceMinor: Number.MAX_SAFE_INTEGER + 1,
          ingredients: ['dough'],
        }),
    ).toThrow(/safe integers/);
  });
});
