import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service.js';

const productDetails = {
  category: true,
  ingredients: { include: { ingredient: true } },
  combo: { include: { items: { include: { product: true } } } },
} satisfies Prisma.ProductInclude;

export type ProductWithDetails = Prisma.ProductGetPayload<{ include: typeof productDetails }>;

@Injectable()
export class CatalogService {
  constructor(private readonly prisma: PrismaService) {}

  async listProducts(query: {
    search?: string | undefined; q?: string | undefined; category?: string | undefined; categoryId?: string | undefined; kind?: 'PIZZA' | 'DRINK' | 'SNACK' | 'DESSERT' | 'COMBO' | 'SAUCE' | undefined;
    minPrice?: number | undefined; maxPrice?: number | undefined; minPriceMinor?: number | undefined; maxPriceMinor?: number | undefined; sort?: 'price_asc' | 'price_desc' | 'name' | string | undefined;
    isPopular?: boolean | undefined; isNew?: boolean | undefined;
    page: number; limit: number;
  }) {
    const search = query.search ?? query.q;
    const minPrice = query.minPrice ?? query.minPriceMinor;
    const maxPrice = query.maxPrice ?? query.maxPriceMinor;
    const where: Prisma.ProductWhereInput = {
      isActive: true,
      ...(search ? { OR: [
        { name: { contains: search, mode: 'insensitive' } },
        { description: { contains: search, mode: 'insensitive' } },
      ] } : {}),
      ...(query.category ? { category: { slug: query.category } } : {}),
      ...(query.categoryId ? { categoryId: query.categoryId } : {}),
      ...(query.isPopular !== undefined ? { isPopular: query.isPopular } : {}),
      ...(query.isNew !== undefined ? { isNew: query.isNew } : {}),
      ...(query.kind ? { kind: query.kind } : {}),
      ...((minPrice !== undefined || maxPrice !== undefined) ? { basePrice: {
        ...(minPrice !== undefined ? { gte: minPrice } : {}),
        ...(maxPrice !== undefined ? { lte: maxPrice } : {}),
      } } : {}),
    };
    const orderBy: Prisma.ProductOrderByWithRelationInput | Prisma.ProductOrderByWithRelationInput[] = query.sort === 'popular'
      ? [{ isPopular: 'desc' }, { name: 'asc' }]
      : query.sort === 'price_asc'
      ? { basePrice: 'asc' } : query.sort === 'price_desc' ? { basePrice: 'desc' } : { name: 'asc' };
    const [total, items] = await this.prisma.$transaction([
      this.prisma.product.count({ where }),
      this.prisma.product.findMany({
        where, include: productDetails, orderBy,
        skip: (query.page - 1) * query.limit, take: query.limit,
      }),
    ]);
    const options = await this.presentationOptions();
    return { items: items.map((product) => this.mapProduct(product, options)), page: query.page, limit: query.limit, total };
  }

  async getProduct(id: string) {
    const product = await this.prisma.product.findFirst({ where: { id, isActive: true }, include: productDetails });
    return product ? this.mapProduct(product, await this.presentationOptions()) : null;
  }

  async getCategories() {
    return this.prisma.productCategory.findMany({ where: { isActive: true }, orderBy: { sortOrder: 'asc' } });
  }

  async getIngredients() {
    return this.prisma.ingredient.findMany({ where: { isActive: true }, orderBy: { name: 'asc' } });
  }

  async getConfigurationOptions() {
    const [sizes, doughTypes] = await Promise.all([
      this.prisma.pizzaSize.findMany({ where: { isActive: true }, orderBy: { sortOrder: 'asc' } }),
      this.prisma.doughType.findMany({ where: { isActive: true }, orderBy: { name: 'asc' } }),
    ]);
    return { sizes, doughTypes };
  }

  async getCombos() {
    const products = await this.prisma.product.findMany({
      where: { kind: 'COMBO', isActive: true }, include: productDetails, orderBy: { name: 'asc' },
    });
    const options = await this.presentationOptions();
    return products.map((product) => this.mapProduct(product, options));
  }

  private async presentationOptions() {
    const [sizes, doughTypes, sauces] = await Promise.all([
      this.prisma.pizzaSize.findMany({ where: { isActive: true }, orderBy: { sortOrder: 'asc' } }),
      this.prisma.doughType.findMany({ where: { isActive: true }, orderBy: { name: 'asc' } }),
      this.prisma.ingredient.findMany({ where: { isActive: true, sku: { in: ['ING-003', 'ING-019'] } }, orderBy: { name: 'asc' } }),
    ]);
    return { sizes, doughTypes, sauces };
  }

  private mapProduct(product: ProductWithDetails, options: Awaited<ReturnType<CatalogService['presentationOptions']>>) {
    return {
      id: product.id, sku: product.sku, slug: product.sku, categoryId: product.categoryId,
      name: product.name, description: product.description,
      kind: product.kind, priceMinor: product.basePrice,
      basePrice: { amountMinor: product.basePrice, currency: 'RUB' },
      imageUrl: product.imageUrl, imageVariant: product.sku,
      isAvailable: product.isActive, isPopular: product.isPopular, isNew: product.isNew,
      spicyLevel: product.spicyLevel,
      variants: product.kind === 'PIZZA' ? options.sizes.map((size) => ({
        sizeId: size.id, label: size.name, diameterCm: size.diameterCm,
        coefficient: size.priceMultiplierBps / 10_000,
      })) : [],
      doughOptions: product.kind === 'PIZZA' ? options.doughTypes.map((dough) => ({
        id: dough.id, label: dough.name, surchargeMinor: dough.priceDelta,
      })) : [],
      sauces: product.kind === 'PIZZA' ? options.sauces.map((sauce) => ({
        id: sauce.id, name: sauce.name, priceMinor: sauce.extraPrice,
      })) : [],
      isCustomizable: product.isCustomizable,
      category: { id: product.category.id, slug: product.category.slug, name: product.category.name },
      ingredients: product.ingredients.map((item) => ({
        id: item.ingredient.id, name: item.ingredient.name, extraPriceMinor: item.ingredient.extraPrice,
        priceMinor: item.ingredient.extraPrice,
        allergens: item.ingredient.allergens, isDefault: item.isDefault, isRemovable: item.isRemovable,
      })),
      combo: product.combo ? {
        items: product.combo.items.map((item) => ({
          productId: item.product.id, name: item.product.name, quantity: item.quantity,
          imageUrl: item.product.imageUrl,
        })),
      } : null,
    };
  }
}
