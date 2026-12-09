import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DomainError } from '../../common/domain-error.js';
import { PrismaService } from '../../infrastructure/prisma/prisma.service.js';
import { definedFields } from './defined-fields.js';
import type {
  CreateCategoryInput,
  CreateDoughTypeInput,
  CreateIngredientInput,
  CreatePizzaSizeInput,
  CreateProductInput,
  UpdateCategoryInput,
  UpdateDoughTypeInput,
  UpdateIngredientInput,
  UpdatePizzaSizeInput,
  UpdateProductInput,
} from './admin-management.schemas.js';

const productInclude = { category: true, ingredients: { include: { ingredient: true } } } satisfies Prisma.ProductInclude;

function assertUnique(error: unknown, message: string): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
    throw new DomainError('RESOURCE_CONFLICT', message);
  }
  throw error;
}

@Injectable()
export class CatalogManagementService {
  constructor(private readonly prisma: PrismaService) {}

  // ---------- Продукты ----------

  async listProducts(query: { isActive?: boolean | undefined; page: number; limit: number }) {
    const where: Prisma.ProductWhereInput = query.isActive === undefined ? {} : { isActive: query.isActive };
    const [total, items] = await this.prisma.$transaction([
      this.prisma.product.count({ where }),
      this.prisma.product.findMany({
        where,
        include: productInclude,
        orderBy: { name: 'asc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);
    return { items, page: query.page, limit: query.limit, total };
  }

  async createProduct(input: CreateProductInput) {
    const category = await this.prisma.productCategory.findUnique({ where: { id: input.categoryId } });
    if (!category) throw new DomainError('NOT_FOUND', 'Категория не найдена.');
    try {
      return await this.prisma.product.create({
        data: {
          categoryId: input.categoryId,
          sku: input.sku,
          name: input.name,
          description: input.description,
          kind: input.kind,
          basePrice: input.basePrice,
          ...(input.imageUrl !== undefined ? { imageUrl: input.imageUrl } : {}),
          ...(input.isCustomizable !== undefined ? { isCustomizable: input.isCustomizable } : {}),
        },
        include: productInclude,
      });
    } catch (error) {
      assertUnique(error, 'Продукт с таким артикулом уже существует.');
    }
  }

  async updateProduct(id: string, input: UpdateProductInput) {
    const existing = await this.prisma.product.findUnique({ where: { id } });
    if (!existing) throw new DomainError('NOT_FOUND', 'Продукт не найден.');
    if (input.expectedVersion !== undefined && input.expectedVersion !== existing.version) {
      throw new DomainError('RESOURCE_CONFLICT');
    }
    if (input.categoryId !== undefined) {
      const category = await this.prisma.productCategory.findUnique({ where: { id: input.categoryId } });
      if (!category) throw new DomainError('NOT_FOUND', 'Категория не найдена.');
    }
    const { expectedVersion: _expectedVersion, ...fields } = input;
    try {
      return await this.prisma.product.update({
        where: { id },
        data: { ...definedFields(fields), version: { increment: 1 } },
        include: productInclude,
      });
    } catch (error) {
      assertUnique(error, 'Продукт с таким артикулом уже существует.');
    }
  }

  /** Мягкое отключение: исторические заказы не затрагиваются, запись не удаляется. */
  async deactivateProduct(id: string) {
    const existing = await this.prisma.product.findUnique({ where: { id } });
    if (!existing) throw new DomainError('NOT_FOUND', 'Продукт не найден.');
    if (!existing.isActive) return existing;
    return this.prisma.product.update({
      where: { id },
      data: { isActive: false, version: { increment: 1 } },
      include: productInclude,
    });
  }

  // ---------- Категории ----------

  listCategories() {
    return this.prisma.productCategory.findMany({ orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }] });
  }

  async createCategory(input: CreateCategoryInput) {
    try {
      return await this.prisma.productCategory.create({
        data: { slug: input.slug, name: input.name, ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}) },
      });
    } catch (error) {
      assertUnique(error, 'Категория с таким слагом или названием уже существует.');
    }
  }

  async updateCategory(id: string, input: UpdateCategoryInput) {
    const existing = await this.prisma.productCategory.findUnique({ where: { id } });
    if (!existing) throw new DomainError('NOT_FOUND', 'Категория не найдена.');
    try {
      return await this.prisma.productCategory.update({ where: { id }, data: definedFields(input) });
    } catch (error) {
      assertUnique(error, 'Категория с таким слагом или названием уже существует.');
    }
  }

  async deactivateCategory(id: string) {
    const existing = await this.prisma.productCategory.findUnique({ where: { id } });
    if (!existing) throw new DomainError('NOT_FOUND', 'Категория не найдена.');
    if (!existing.isActive) return existing;
    return this.prisma.$transaction(async (transaction) => {
      await transaction.product.updateMany({ where: { categoryId: id }, data: { isActive: false, version: { increment: 1 } } });
      return transaction.productCategory.update({ where: { id }, data: { isActive: false } });
    });
  }

  // ---------- Ингредиенты ----------

  listIngredients() {
    return this.prisma.ingredient.findMany({ orderBy: { name: 'asc' } });
  }

  async createIngredient(input: CreateIngredientInput) {
    try {
      return await this.prisma.ingredient.create({
        data: {
          sku: input.sku,
          name: input.name,
          extraPrice: input.extraPrice,
          ...(input.allergens !== undefined ? { allergens: input.allergens } : {}),
        },
      });
    } catch (error) {
      assertUnique(error, 'Ингредиент с таким артикулом или названием уже существует.');
    }
  }

  async updateIngredient(id: string, input: UpdateIngredientInput) {
    const existing = await this.prisma.ingredient.findUnique({ where: { id } });
    if (!existing) throw new DomainError('NOT_FOUND', 'Ингредиент не найден.');
    try {
      return await this.prisma.ingredient.update({ where: { id }, data: definedFields(input) });
    } catch (error) {
      assertUnique(error, 'Ингредиент с таким артикулом или названием уже существует.');
    }
  }

  async deactivateIngredient(id: string) {
    const existing = await this.prisma.ingredient.findUnique({ where: { id } });
    if (!existing) throw new DomainError('NOT_FOUND', 'Ингредиент не найден.');
    if (!existing.isActive) return existing;
    return this.prisma.ingredient.update({ where: { id }, data: { isActive: false } });
  }

  // ---------- Размеры пиццы ----------

  listPizzaSizes() {
    return this.prisma.pizzaSize.findMany({ orderBy: [{ sortOrder: 'asc' }, { diameterCm: 'asc' }] });
  }

  async createPizzaSize(input: CreatePizzaSizeInput) {
    try {
      return await this.prisma.pizzaSize.create({
        data: {
          code: input.code,
          name: input.name,
          diameterCm: input.diameterCm,
          priceMultiplierBps: input.priceMultiplierBps,
          ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
        },
      });
    } catch (error) {
      assertUnique(error, 'Размер с таким кодом или названием уже существует.');
    }
  }

  async updatePizzaSize(id: string, input: UpdatePizzaSizeInput) {
    const existing = await this.prisma.pizzaSize.findUnique({ where: { id } });
    if (!existing) throw new DomainError('NOT_FOUND', 'Размер пиццы не найден.');
    try {
      return await this.prisma.pizzaSize.update({ where: { id }, data: definedFields(input) });
    } catch (error) {
      assertUnique(error, 'Размер с таким кодом или названием уже существует.');
    }
  }

  async deactivatePizzaSize(id: string) {
    const existing = await this.prisma.pizzaSize.findUnique({ where: { id } });
    if (!existing) throw new DomainError('NOT_FOUND', 'Размер пиццы не найден.');
    if (!existing.isActive) return existing;
    return this.prisma.pizzaSize.update({ where: { id }, data: { isActive: false } });
  }

  // ---------- Типы теста ----------

  listDoughTypes() {
    return this.prisma.doughType.findMany({ orderBy: { name: 'asc' } });
  }

  async createDoughType(input: CreateDoughTypeInput) {
    try {
      return await this.prisma.doughType.create({
        data: {
          code: input.code,
          name: input.name,
          ...(input.priceDelta !== undefined ? { priceDelta: input.priceDelta } : {}),
        },
      });
    } catch (error) {
      assertUnique(error, 'Тип теста с таким кодом или названием уже существует.');
    }
  }

  async updateDoughType(id: string, input: UpdateDoughTypeInput) {
    const existing = await this.prisma.doughType.findUnique({ where: { id } });
    if (!existing) throw new DomainError('NOT_FOUND', 'Тип теста не найден.');
    try {
      return await this.prisma.doughType.update({ where: { id }, data: definedFields(input) });
    } catch (error) {
      assertUnique(error, 'Тип теста с таким кодом или названием уже существует.');
    }
  }

  async deactivateDoughType(id: string) {
    const existing = await this.prisma.doughType.findUnique({ where: { id } });
    if (!existing) throw new DomainError('NOT_FOUND', 'Тип теста не найден.');
    if (!existing.isActive) return existing;
    return this.prisma.doughType.update({ where: { id }, data: { isActive: false } });
  }
}
