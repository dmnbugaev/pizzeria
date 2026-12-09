import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { ZodSchemaPipe } from '../../common/zod-schema.pipe.js';
import { Roles } from '../auth/auth.decorators.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import {
  createCategorySchema,
  createDoughTypeSchema,
  createIngredientSchema,
  createPizzaSizeSchema,
  createProductSchema,
  updateCategorySchema,
  updateDoughTypeSchema,
  updateIngredientSchema,
  updatePizzaSizeSchema,
  updateProductSchema,
  uuidParamSchema,
  type CreateCategoryInput,
  type CreateDoughTypeInput,
  type CreateIngredientInput,
  type CreatePizzaSizeInput,
  type CreateProductInput,
  type UpdateCategoryInput,
  type UpdateDoughTypeInput,
  type UpdateIngredientInput,
  type UpdatePizzaSizeInput,
  type UpdateProductInput,
} from './admin-management.schemas.js';
import { CatalogManagementService } from './catalog-management.service.js';

const listProductsQuerySchema = z
  .object({
    isActive: z.enum(['true', 'false']).optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();

@ApiTags('Администрирование каталога')
@ApiBearerAuth()
@Controller('admin-management/catalog')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
export class CatalogManagementController {
  constructor(private readonly catalog: CatalogManagementService) {}

  // ---------- Продукты ----------

  @Get('products')
  listProducts(@Query(new ZodSchemaPipe(listProductsQuerySchema)) query: z.infer<typeof listProductsQuerySchema>) {
    return this.catalog.listProducts({
      isActive: query.isActive === undefined ? undefined : query.isActive === 'true',
      page: query.page,
      limit: query.limit,
    });
  }

  @Post('products')
  createProduct(@Body(new ZodSchemaPipe(createProductSchema)) input: CreateProductInput) {
    return this.catalog.createProduct(input);
  }

  @Patch('products/:id')
  updateProduct(
    @Param('id', new ZodSchemaPipe(uuidParamSchema)) id: string,
    @Body(new ZodSchemaPipe(updateProductSchema)) input: UpdateProductInput,
  ) {
    return this.catalog.updateProduct(id, input);
  }

  /** Мягкое отключение вместо удаления: исторические заказы сохраняются. */
  @Delete('products/:id')
  deactivateProduct(@Param('id', new ZodSchemaPipe(uuidParamSchema)) id: string) {
    return this.catalog.deactivateProduct(id);
  }

  // ---------- Категории ----------

  @Get('categories')
  listCategories() {
    return this.catalog.listCategories();
  }

  @Post('categories')
  createCategory(@Body(new ZodSchemaPipe(createCategorySchema)) input: CreateCategoryInput) {
    return this.catalog.createCategory(input);
  }

  @Patch('categories/:id')
  updateCategory(
    @Param('id', new ZodSchemaPipe(uuidParamSchema)) id: string,
    @Body(new ZodSchemaPipe(updateCategorySchema)) input: UpdateCategoryInput,
  ) {
    return this.catalog.updateCategory(id, input);
  }

  @Delete('categories/:id')
  deactivateCategory(@Param('id', new ZodSchemaPipe(uuidParamSchema)) id: string) {
    return this.catalog.deactivateCategory(id);
  }

  // ---------- Ингредиенты ----------

  @Get('ingredients')
  listIngredients() {
    return this.catalog.listIngredients();
  }

  @Post('ingredients')
  createIngredient(@Body(new ZodSchemaPipe(createIngredientSchema)) input: CreateIngredientInput) {
    return this.catalog.createIngredient(input);
  }

  @Patch('ingredients/:id')
  updateIngredient(
    @Param('id', new ZodSchemaPipe(uuidParamSchema)) id: string,
    @Body(new ZodSchemaPipe(updateIngredientSchema)) input: UpdateIngredientInput,
  ) {
    return this.catalog.updateIngredient(id, input);
  }

  @Delete('ingredients/:id')
  deactivateIngredient(@Param('id', new ZodSchemaPipe(uuidParamSchema)) id: string) {
    return this.catalog.deactivateIngredient(id);
  }

  // ---------- Размеры пиццы ----------

  @Get('sizes')
  listPizzaSizes() {
    return this.catalog.listPizzaSizes();
  }

  @Post('sizes')
  createPizzaSize(@Body(new ZodSchemaPipe(createPizzaSizeSchema)) input: CreatePizzaSizeInput) {
    return this.catalog.createPizzaSize(input);
  }

  @Patch('sizes/:id')
  updatePizzaSize(
    @Param('id', new ZodSchemaPipe(uuidParamSchema)) id: string,
    @Body(new ZodSchemaPipe(updatePizzaSizeSchema)) input: UpdatePizzaSizeInput,
  ) {
    return this.catalog.updatePizzaSize(id, input);
  }

  @Delete('sizes/:id')
  deactivatePizzaSize(@Param('id', new ZodSchemaPipe(uuidParamSchema)) id: string) {
    return this.catalog.deactivatePizzaSize(id);
  }

  // ---------- Типы теста ----------

  @Get('dough-types')
  listDoughTypes() {
    return this.catalog.listDoughTypes();
  }

  @Post('dough-types')
  createDoughType(@Body(new ZodSchemaPipe(createDoughTypeSchema)) input: CreateDoughTypeInput) {
    return this.catalog.createDoughType(input);
  }

  @Patch('dough-types/:id')
  updateDoughType(
    @Param('id', new ZodSchemaPipe(uuidParamSchema)) id: string,
    @Body(new ZodSchemaPipe(updateDoughTypeSchema)) input: UpdateDoughTypeInput,
  ) {
    return this.catalog.updateDoughType(id, input);
  }

  @Delete('dough-types/:id')
  deactivateDoughType(@Param('id', new ZodSchemaPipe(uuidParamSchema)) id: string) {
    return this.catalog.deactivateDoughType(id);
  }
}
