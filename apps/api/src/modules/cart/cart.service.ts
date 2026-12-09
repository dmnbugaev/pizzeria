import { Injectable } from '@nestjs/common';
import type { CartItemInput } from '@anime-pizza/contracts';
import { DomainError } from '../../common/domain-error.js';
import { PrismaService } from '../../infrastructure/prisma/prisma.service.js';
import { ProductPricingService, type ProductPriceSnapshot } from '../catalog/product-pricing.service.js';

@Injectable()
export class CartService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pricing: ProductPricingService,
  ) {}

  async getCart(customerId: string) {
    const cart = await this.prisma.cart.findFirst({
      where: { customerId, status: 'ACTIVE' },
      include: { items: { include: { product: true, pizzaSize: true, doughType: true, options: { include: { ingredient: true } } }, orderBy: { createdAt: 'asc' } } },
    });
    return cart ? this.mapCart(cart) : { id: null, version: 0, currency: 'RUB', items: [], subtotalMinor: 0, subtotal: { amountMinor: 0, currency: 'RUB' }, itemCount: 0, itemsCount: 0 };
  }

  async addItem(customerId: string, input: CartItemInput) {
    const snapshot = await this.pricing.calculate(input.productId, input.quantity, input.configuration);
    const cartId = await this.prisma.$transaction(async (transaction) => {
      await transaction.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${customerId}))`;
      let cart = await transaction.cart.findFirst({ where: { customerId, status: 'ACTIVE' } });
      if (!cart) cart = await transaction.cart.create({ data: { customerId } });
      await transaction.cartItem.create({
        data: {
          cartId: cart.id, productId: input.productId, quantity: input.quantity,
          unitPrice: snapshot.unitPriceMinor, pizzaSizeId: snapshot.sizeId, doughTypeId: snapshot.doughId,
          options: { create: snapshot.options },
        },
      });
      await transaction.cart.update({ where: { id: cart.id }, data: { version: { increment: 1 } } });
      return cart.id;
    });
    return this.getCartById(cartId, customerId);
  }

  async updateItem(customerId: string, itemId: string, input: {
    productId?: string | undefined;
    quantity?: number | undefined;
    configuration?: CartItemInput['configuration'] | undefined;
  }) {
    const existing = await this.prisma.cartItem.findFirst({
      where: { id: itemId, cart: { customerId, status: 'ACTIVE' } },
    });
    if (!existing) throw new DomainError('NOT_FOUND', 'Позиция корзины не найдена.');
    const quantity = input.quantity ?? existing.quantity;
    const snapshot: ProductPriceSnapshot = input.configuration
      ? await this.pricing.calculate(existing.productId, quantity, input.configuration)
      : {
          productId: existing.productId,
          sizeId: existing.pizzaSizeId,
          doughId: existing.doughTypeId,
          unitPriceMinor: existing.unitPrice,
          pricingItem: {
            productId: existing.productId,
            quantity,
            basePriceMinor: existing.unitPrice,
            sizeCoefficient: 1,
            doughSurchargeMinor: 0,
            addonPricesMinor: [],
          },
          options: [],
        };
    await this.prisma.$transaction(async (transaction) => {
      await transaction.cartItem.update({
        where: { id: itemId },
        data: {
          quantity,
          ...(input.configuration ? {
            unitPrice: snapshot.unitPriceMinor,
            pizzaSizeId: snapshot.sizeId,
            doughTypeId: snapshot.doughId,
            options: { deleteMany: {}, create: snapshot.options },
          } : {}),
          version: { increment: 1 },
        },
      });
      await transaction.cart.update({ where: { id: existing.cartId }, data: { version: { increment: 1 } } });
    });
    return this.getCart(customerId);
  }

  async removeItem(customerId: string, itemId: string) {
    const existing = await this.prisma.cartItem.findFirst({
      where: { id: itemId, cart: { customerId, status: 'ACTIVE' } },
    });
    if (!existing) throw new DomainError('NOT_FOUND', 'Позиция корзины не найдена.');
    await this.prisma.$transaction([
      this.prisma.cartItem.delete({ where: { id: itemId } }),
      this.prisma.cart.update({ where: { id: existing.cartId }, data: { version: { increment: 1 } } }),
    ]);
    return this.getCart(customerId);
  }

  async clear(customerId: string) {
    const cart = await this.prisma.cart.findFirst({ where: { customerId, status: 'ACTIVE' } });
    if (!cart) return this.getCart(customerId);
    await this.prisma.$transaction([
      this.prisma.cartItem.deleteMany({ where: { cartId: cart.id } }),
      this.prisma.cart.update({ where: { id: cart.id }, data: { version: { increment: 1 } } }),
    ]);
    return this.getCart(customerId);
  }

  private async getCartById(cartId: string, customerId: string) {
    const cart = await this.prisma.cart.findFirst({
      where: { id: cartId, customerId },
      include: { items: { include: { product: true, pizzaSize: true, doughType: true, options: { include: { ingredient: true } } }, orderBy: { createdAt: 'asc' } } },
    });
    if (!cart) throw new DomainError('NOT_FOUND');
    return this.mapCart(cart);
  }

  private mapCart(cart: any) {
    const items = cart.items.map((item: any) => ({
      id: item.id, productId: item.productId, name: item.product.name, productName: item.product.name,
      kind: item.product.kind, imageUrl: item.product.imageUrl, imageVariant: item.product.sku, quantity: item.quantity, unitPriceMinor: item.unitPrice,
      totalMinor: item.unitPrice * item.quantity,
      unitPrice: { amountMinor: item.unitPrice, currency: 'RUB' },
      lineTotal: { amountMinor: item.unitPrice * item.quantity, currency: 'RUB' },
      configuration: item.product.kind === 'PIZZA' ? {
        sizeId: item.pizzaSizeId, sizeLabel: item.pizzaSize?.name ?? '',
        doughId: item.doughTypeId, doughLabel: item.doughType?.name ?? '',
        extras: item.options.filter((option: any) => option.action === 'EXTRA').map((option: any) => ({ id: option.ingredientId, name: option.ingredient.name, priceMinor: option.unitPrice })),
        removals: item.options.filter((option: any) => option.action === 'REMOVED').map((option: any) => ({ id: option.ingredientId, name: option.ingredient.name })),
        sauces: [],
      } : null,
      sizeId: item.pizzaSizeId, doughId: item.doughTypeId,
      options: item.options.map((option: any) => ({
        ingredientId: option.ingredientId, name: option.ingredient.name,
        action: option.action, unitPriceMinor: option.unitPrice,
      })),
    }));
    return {
      id: cart.id, version: cart.version, currency: cart.currency, items,
      subtotalMinor: items.reduce((sum: number, item: any) => sum + item.totalMinor, 0),
      subtotal: { amountMinor: items.reduce((sum: number, item: any) => sum + item.totalMinor, 0), currency: 'RUB' },
      itemCount: items.reduce((sum: number, item: any) => sum + item.quantity, 0),
      itemsCount: items.reduce((sum: number, item: any) => sum + item.quantity, 0),
    };
  }
}
