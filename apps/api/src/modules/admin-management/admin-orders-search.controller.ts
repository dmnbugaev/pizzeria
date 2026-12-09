import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ZodSchemaPipe } from '../../common/zod-schema.pipe.js';
import { Roles } from '../auth/auth.decorators.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { adminOrdersQuerySchema, type AdminOrdersQuery } from './admin-management.schemas.js';
import { AdminOrdersSearchService } from './admin-orders-search.service.js';

@ApiTags('Администрирование заказов: поиск')
@ApiBearerAuth()
@Controller('admin-management/orders')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
export class AdminOrdersSearchController {
  constructor(private readonly orders: AdminOrdersSearchService) {}

  @Get()
  search(@Query(new ZodSchemaPipe(adminOrdersQuerySchema)) query: AdminOrdersQuery) {
    return this.orders.search(query);
  }
}
