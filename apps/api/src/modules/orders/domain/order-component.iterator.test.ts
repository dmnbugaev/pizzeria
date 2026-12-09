import { describe, expect, it } from 'vitest';
import { Drink } from '../../catalog/domain/product.js';
import { OrderComponentIterator } from './order-component.iterator.js';
import { ComboProduct, SingleProduct } from './order-component.js';

const leaf = (id: string): SingleProduct =>
  new SingleProduct({
    id,
    product: new Drink({
      id: `product-${id}`,
      name: id,
      description: id,
      basePriceMinor: 100,
      ingredients: [],
      volumeMillilitres: 100,
      servingTemperature: 'COLD',
      carbonated: false,
    }),
  });

const combo = (
  id: string,
  children: NonNullable<ConstructorParameters<typeof ComboProduct>[0]['children']>,
) => new ComboProduct({ id, name: id, fixedPriceMinor: 100, children });

describe('OrderComponentIterator', () => {
  it('iterates a standalone leaf and implements the TypeScript iterator protocol', () => {
    const item = leaf('single');
    const iterator = item.createIterator();

    expect(iterator[Symbol.iterator]()).toBe(iterator);
    expect(iterator.next()).toEqual({ done: false, value: item });
    expect(iterator.next().done).toBe(true);
    expect(iterator.next().done).toBe(true);
  });

  it('traverses composite and nested nodes in pre-order depth-first order', () => {
    const tree = combo('root', [
      combo('left', [leaf('left-a'), leaf('left-b')]),
      leaf('middle'),
      combo('right', [combo('right-inner', [leaf('right-a')])]),
    ]);

    expect([...tree.createIterator()].map((component) => component.id)).toEqual([
      'root',
      'left',
      'left-a',
      'left-b',
      'middle',
      'right',
      'right-inner',
      'right-a',
    ]);
  });

  it('has explicit empty behavior and yields an empty combo root only once', () => {
    const emptyIterator = new OrderComponentIterator();
    expect(emptyIterator.next()).toEqual({ done: true, value: undefined });
    expect([...emptyIterator]).toEqual([]);

    const emptyCombo = combo('empty', []);
    expect([...emptyCombo.createIterator()].map((component) => component.id)).toEqual(['empty']);
  });
});
