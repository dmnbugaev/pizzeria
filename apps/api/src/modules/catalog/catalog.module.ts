import { Module } from '@nestjs/common';
import { CatalogController, ProductsController } from './catalog.controller.js';
import { CatalogService } from './catalog.service.js';
import { ProductPricingService } from './product-pricing.service.js';

@Module({
  controllers: [ProductsController, CatalogController],
  providers: [CatalogService, ProductPricingService],
  exports: [CatalogService, ProductPricingService],
})
export class CatalogModule {}
