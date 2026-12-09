import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ZodSchemaPipe } from '../../common/zod-schema.pipe.js';
import { Roles } from '../auth/auth.decorators.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { analyticsRangeSchema, type AnalyticsRange } from './admin-management.schemas.js';
import { AdminAnalyticsService } from './admin-analytics.service.js';

/**
 * Аналитика администратора. Маршрут admin/analytics не конфликтует
 * с существующим admin/orders.
 */
@ApiTags('Административная аналитика')
@ApiBearerAuth()
@Controller('admin/analytics')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
export class AdminAnalyticsController {
  constructor(private readonly analytics: AdminAnalyticsService) {}

  @Get('orders')
  orders(@Query(new ZodSchemaPipe(analyticsRangeSchema)) range: AnalyticsRange) {
    return this.analytics.orders(range);
  }

  @Get('revenue')
  revenue(@Query(new ZodSchemaPipe(analyticsRangeSchema)) range: AnalyticsRange) {
    return this.analytics.revenue(range);
  }

  @Get('kitchen')
  kitchen(@Query(new ZodSchemaPipe(analyticsRangeSchema)) range: AnalyticsRange) {
    return this.analytics.kitchen(range);
  }

  @Get('delivery')
  delivery(@Query(new ZodSchemaPipe(analyticsRangeSchema)) range: AnalyticsRange) {
    return this.analytics.delivery(range);
  }

  @Get('predictions')
  predictions(@Query(new ZodSchemaPipe(analyticsRangeSchema)) range: AnalyticsRange) {
    return this.analytics.predictions(range);
  }
}
