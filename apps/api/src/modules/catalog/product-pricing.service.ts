import { Injectable } from '@nestjs/common';
import type { PizzaConfiguration } from '@anime-pizza/contracts';
import { DomainError } from '../../common/domain-error.js';
import { PrismaService } from '../../infrastructure/prisma/prisma.service.js';
import { unitPriceMinor, type PricingCartItem } from '../mathematical-model/index.js';
import { ComboProduct, SingleProduct } from '../orders/domain/order-component.js';
import { Dessert, Drink, Pizza, Product, Snack } from './domain/product.js';
import { AdditionalIngredientDecorator, BasePizza, ExtraCheeseDecorator, MushroomDecorator, PepperoniDecorator, PizzaComponent, SauceDecorator } from './domain/pizza-component.js';

export interface ProductPriceSnapshot {
  productId: string;
  cartItemId?: string;
  sizeId: string | null;
  doughId: string | null;
  unitPriceMinor: number;
  pricingItem: PricingCartItem;
  composition?: { description: string; ingredients: unknown; kitchenTasks: unknown };
  options: Array<{ ingredientId: string; action: 'EXTRA' | 'REMOVED'; unitPrice: number }>;
}

@Injectable()
export class ProductPricingService {
  constructor(private readonly prisma: PrismaService) {}

  async calculate(productId: string, quantity: number, configuration?: PizzaConfiguration): Promise<ProductPriceSnapshot> {
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 20) {
      throw new DomainError('INVALID_PRODUCT_CONFIGURATION', 'Количество должно быть от 1 до 20.');
    }
    const product = await this.prisma.product.findFirst({
      where: { id: productId, isActive: true },
      include: { ingredients: { include: { ingredient: true } }, combo: { include: { items: { include: { product: { include: { ingredients: { include: { ingredient: true } } } } } } } } },
    });
    if (!product) throw new DomainError('PRODUCT_UNAVAILABLE');
    if (product.kind === 'COMBO') {
      if (configuration || !product.combo) throw new DomainError('INVALID_PRODUCT_CONFIGURATION');
      const component = new ComboProduct({
        id: product.id, name: product.name, fixedPriceMinor: product.basePrice,
        children: product.combo.items.map((item) => new SingleProduct({
          id: item.productId, product: this.toDomainProduct(item.product), quantity: item.quantity,
        })),
      });
      const pricingItem: PricingCartItem = {
        productId, quantity, basePriceMinor: component.totalPriceMinor,
        sizeCoefficient: 1, doughSurchargeMinor: 0, addonPricesMinor: [],
      };
      return {
        productId, sizeId: null, doughId: null, unitPriceMinor: component.totalPriceMinor,
        pricingItem, options: [],
        composition: {
          description: component.description,
          ingredients: component.aggregateIngredients(),
          kitchenTasks: component.getKitchenTasks(),
        },
      };
    }
    if (product.kind !== 'PIZZA') {
      if (configuration) throw new DomainError('INVALID_PRODUCT_CONFIGURATION', 'Этот товар нельзя настраивать.');
      const pricingItem: PricingCartItem = {
        productId, quantity, basePriceMinor: product.basePrice, sizeCoefficient: 1,
        doughSurchargeMinor: 0, addonPricesMinor: [],
      };
      return { productId, sizeId: null, doughId: null, unitPriceMinor: product.basePrice, pricingItem, options: [] };
    }

    const [defaultSize, defaultDough] = await Promise.all([
      this.prisma.pizzaSize.findFirst({ where: { isActive: true }, orderBy: { sortOrder: 'asc' } }),
      this.prisma.doughType.findFirst({ where: { isActive: true }, orderBy: { name: 'asc' } }),
    ]);
    const size = configuration?.sizeId
      ? await this.prisma.pizzaSize.findFirst({ where: { id: configuration.sizeId, isActive: true } })
      : defaultSize;
    const dough = configuration?.doughId
      ? await this.prisma.doughType.findFirst({ where: { id: configuration.doughId, isActive: true } })
      : defaultDough;
    if (!size || !dough) throw new DomainError('INVALID_PRODUCT_CONFIGURATION', 'Размер или тесто недоступны.');

    const defaultIngredients = new Map(product.ingredients.map((item) => [item.ingredientId, item]));
    const removed = configuration?.removedIngredientIds ?? [];
    if (removed.some((id) => !defaultIngredients.get(id)?.isRemovable)) {
      throw new DomainError('INVALID_PRODUCT_CONFIGURATION', 'Один из стандартных ингредиентов нельзя удалить.');
    }
    const extraIds = [...new Set([...(configuration?.extraIngredientIds ?? []), ...(configuration?.sauceIds ?? [])])];
    const extras = extraIds.length
      ? await this.prisma.ingredient.findMany({ where: { id: { in: extraIds }, isActive: true } })
      : [];
    if (extras.length !== extraIds.length) throw new DomainError('INVALID_PRODUCT_CONFIGURATION', 'Дополнительный ингредиент недоступен.');

    let decorated: PizzaComponent = new BasePizza({
      name: product.name,
      size: size.diameterCm <= 25 ? 'SMALL' : size.diameterCm >= 35 ? 'LARGE' : 'MEDIUM',
      dough: dough.code.toUpperCase().includes('THIN') ? 'THIN' : dough.code.toUpperCase().includes('THICK') ? 'THICK' : 'CLASSIC',
      basePriceMinor: product.basePrice,
      ingredients: product.ingredients.map((item) => item.ingredient.name),
    });
    for (const ingredient of extras) {
      const name = ingredient.name.toLocaleLowerCase('ru-RU');
      if (name.includes('сыр') || name.includes('mozzarella') || name.includes('cheese')) {
        decorated = new ExtraCheeseDecorator(decorated, ingredient.extraPrice);
      } else if (name.includes('гриб') || name.includes('mushroom')) {
        decorated = new MushroomDecorator(decorated, ingredient.extraPrice);
      } else if (name.includes('пепперони') || name.includes('pepperoni')) {
        decorated = new PepperoniDecorator(decorated, ingredient.extraPrice);
      } else if ((configuration?.sauceIds ?? []).includes(ingredient.id)) {
        decorated = new SauceDecorator(decorated, ingredient.name, ingredient.extraPrice);
      } else {
        decorated = new AdditionalIngredientDecorator(decorated, ingredient.name, ingredient.extraPrice);
      }
    }
    const decoratedAddonsMinor = decorated.priceMinor - product.basePrice;

    const pricingItem: PricingCartItem = {
      productId, quantity,
      basePriceMinor: product.basePrice,
      sizeCoefficient: size.priceMultiplierBps / 10_000,
      doughSurchargeMinor: dough.priceDelta,
      addonPricesMinor: decoratedAddonsMinor ? [decoratedAddonsMinor] : [],
    };
    const unitPriceMinorValue = unitPriceMinor(pricingItem);
    return {
      productId, sizeId: size.id, doughId: dough.id, unitPriceMinor: unitPriceMinorValue, pricingItem,
      composition: { description: decorated.description, ingredients: decorated.ingredients, kitchenTasks: [] },
      options: [
        ...extras.map((ingredient) => ({ ingredientId: ingredient.id, action: 'EXTRA' as const, unitPrice: ingredient.extraPrice })),
        ...removed.map((ingredientId) => ({ ingredientId, action: 'REMOVED' as const, unitPrice: 0 })),
      ],
    };
  }

  private toDomainProduct(product: any): Product {
    const config = {
      id: product.id, name: product.name, description: product.description,
      basePriceMinor: product.basePrice,
      ingredients: product.ingredients.map((item: any) => item.ingredient.name),
    };
    if (product.kind === 'PIZZA') return new Pizza({ ...config, size: 'MEDIUM', dough: 'CLASSIC', bakeMinutes: 12 });
    if (product.kind === 'DRINK') return new Drink({ ...config, volumeMillilitres: 500, servingTemperature: 'COLD', carbonated: false });
    if (product.kind === 'SNACK') return new Snack({ ...config, portionGrams: 150, heatingRequired: false });
    return new Dessert({ ...config, portionGrams: 120, requiresRefrigeration: true });
  }
}
