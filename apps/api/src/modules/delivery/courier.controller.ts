import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '@anime-pizza/contracts';
import { z } from 'zod';
import { CurrentUser, Roles } from '../auth/auth.decorators.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { ZodSchemaPipe } from '../../common/zod-schema.pipe.js';
import { OrderOperationsService } from '../orders/application/order-operations.service.js';
import { CourierService } from './courier.service.js';

const completeSchema = z.object({ orderId: z.string().uuid(), expectedVersion: z.number().int().positive() }).strict();
const failureSchema = z.object({ reason: z.string().trim().min(3).max(500) }).strict();

@ApiTags('Курьер')
@ApiBearerAuth()
@Controller('courier/deliveries')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('COURIER')
export class CourierController {
  constructor(private readonly courier: CourierService, private readonly operations: OrderOperationsService) {}
  @Get() list(@CurrentUser() user: AuthUser) { return this.courier.deliveries(user); }
  @Post(':id/confirm-feasibility') feasibility(@CurrentUser() user: AuthUser, @Param('id') id: string) { return this.courier.confirmFeasibility(user, id); }
  @Post(':id/complete') async complete(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(new ZodSchemaPipe(completeSchema)) input: z.infer<typeof completeSchema>) {
    // deliveryId из пути обязан принадлежать курьеру и указывать на body.orderId:
    // иначе курьер мог бы завершить чужой заказ B через path своей доставки A.
    await this.courier.assertDeliveryMatchesOrder(user, id, input.orderId);
    return this.operations.execute(user, input.orderId, 'COMPLETE_DELIVERY', input.expectedVersion);
  }
  @Post(':id/report-failure') failure(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(new ZodSchemaPipe(failureSchema)) input: z.infer<typeof failureSchema>) {
    return this.courier.fail(user, id, input.reason);
  }
}
