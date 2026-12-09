import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { AdminAnalyticsController } from './admin-analytics.controller.js';
import { AdminAnalyticsService } from './admin-analytics.service.js';
import { AdminOrdersSearchController } from './admin-orders-search.controller.js';
import { AdminOrdersSearchService } from './admin-orders-search.service.js';
import { CatalogManagementController } from './catalog-management.controller.js';
import { CatalogManagementService } from './catalog-management.service.js';
import { LogisticsController } from './logistics.controller.js';
import { LogisticsService } from './logistics.service.js';
import { ModelParametersController } from './model-parameters.controller.js';
import { ModelParametersService } from './model-parameters.service.js';
import { PromotionsController } from './promotions.controller.js';
import { PromotionsService } from './promotions.service.js';

@Module({
  imports: [AuthModule],
  controllers: [
    CatalogManagementController,
    PromotionsController,
    LogisticsController,
    ModelParametersController,
    AdminAnalyticsController,
    AdminOrdersSearchController,
  ],
  providers: [
    CatalogManagementService,
    PromotionsService,
    LogisticsService,
    ModelParametersService,
    AdminAnalyticsService,
    AdminOrdersSearchService,
  ],
})
export class AdminManagementModule {}
