import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '@anime-pizza/contracts';
import { z } from 'zod';
import { CurrentUser, Roles } from '../auth/auth.decorators.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { ZodSchemaPipe } from '../../common/zod-schema.pipe.js';
import { OrdersService } from './orders.service.js';

const pagination = z.object({ page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(1).max(100).default(20) }).strict();
const cancellation = z.object({ reason: z.string().trim().min(3).max(500) }).strict();

@ApiTags('Заказы')
@ApiBearerAuth()
@Controller('orders')
@UseGuards(JwtAuthGuard, RolesGuard)
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}
  @Get() list(@CurrentUser() user: AuthUser, @Query(new ZodSchemaPipe(pagination)) query: z.infer<typeof pagination>) {
    return this.orders.list(user, query.page, query.limit);
  }
  @Get(':id') get(@CurrentUser() user: AuthUser, @Param('id') id: string) { return this.orders.get(user, id); }
  @Get(':id/history') history(@CurrentUser() user: AuthUser, @Param('id') id: string) { return this.orders.history(user, id); }
  @Get(':id/process-events') events(@CurrentUser() user: AuthUser, @Param('id') id: string) { return this.orders.processEvents(user, id); }
  @Post(':id/repeat') @Roles('CUSTOMER') repeat(@CurrentUser() user: AuthUser, @Param('id') id: string) { return this.orders.repeat(user, id); }
  @Post(':id/cancel') @Roles('CUSTOMER', 'ADMIN') cancel(
    @CurrentUser() user: AuthUser, @Param('id') id: string,
    @Body(new ZodSchemaPipe(cancellation)) input: { reason: string },
  ) { return this.orders.cancel(user, id, input.reason); }
}
