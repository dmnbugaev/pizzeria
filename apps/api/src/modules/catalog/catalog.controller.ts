import { Body, Controller, Get, NotFoundException, Param, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { ZodSchemaPipe } from '../../common/zod-schema.pipe.js';
import { CatalogService } from './catalog.service.js';
import { PizzaConfigurationSchema, type PizzaConfiguration } from '@anime-pizza/contracts';
import { ProductPricingService } from './product-pricing.service.js';

const productQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  q: z.string().trim().max(100).optional(),
  category: z.string().trim().max(60).optional(),
  categoryId: z.string().uuid().optional(),
  isPopular: z.enum(['true', 'false']).transform((value) => value === 'true').optional(),
  isNew: z.enum(['true', 'false']).transform((value) => value === 'true').optional(),
  minPriceMinor: z.coerce.number().int().nonnegative().optional(),
  maxPriceMinor: z.coerce.number().int().nonnegative().optional(),
  kind: z.enum(['PIZZA', 'DRINK', 'SNACK', 'DESSERT', 'COMBO', 'SAUCE']).optional(),
  minPrice: z.coerce.number().int().nonnegative().optional(),
  maxPrice: z.coerce.number().int().nonnegative().optional(),
  sort: z.enum(['popular', 'price_asc', 'price_desc', 'name']).default('popular'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
}).strict();

@ApiTags('Каталог')
@Controller('products')
export class ProductsController {
  constructor(private readonly catalog: CatalogService, private readonly pricing: ProductPricingService) {}
  @Post(':id/price') async price(@Param('id') id: string, @Body(new ZodSchemaPipe(PizzaConfigurationSchema)) configuration: PizzaConfiguration) {
    const result = await this.pricing.calculate(id, 1, configuration);
    return {
      unitPrice: { amountMinor: result.unitPriceMinor, currency: 'RUB' },
      breakdown: [
        { label: 'Базовая цена и размер', amountMinor: result.pricingItem.basePriceMinor },
        { label: 'Тесто', amountMinor: result.pricingItem.doughSurchargeMinor },
        { label: 'Дополнения', amountMinor: result.pricingItem.addonPricesMinor.reduce((sum, price) => sum + price, 0) },
      ],
      composition: result.composition ?? null,
    };
  }
  @Get() list(@Query(new ZodSchemaPipe(productQuerySchema)) query: z.infer<typeof productQuerySchema>) {
    return this.catalog.listProducts(query);
  }
  @Get(':id') async get(@Param('id') id: string) {
    const product = await this.catalog.getProduct(id);
    if (!product) throw new NotFoundException('Товар не найден.');
    return product;
  }
}

@ApiTags('Каталог')
@Controller()
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}
  @Get('categories') categories() { return this.catalog.getCategories(); }
  @Get('ingredients') ingredients() { return this.catalog.getIngredients(); }
  @Get('pizza-options') options() { return this.catalog.getConfigurationOptions(); }
  @Get('combos') combos() { return this.catalog.getCombos(); }
}
