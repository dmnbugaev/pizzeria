import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '@anime-pizza/contracts';
import { z } from 'zod';
import { CurrentUser, Roles } from '../auth/auth.decorators.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { ZodSchemaPipe } from '../../common/zod-schema.pipe.js';
import { OrdersService } from '../orders/orders.service.js';
import { OrderOperationsService } from '../orders/application/order-operations.service.js';

const actionSchema = z.object({ expectedVersion: z.number().int().positive(), reason: z.string().trim().min(3).max(500).optional() }).strict();
const rejectSchema = actionSchema.extend({ reason: z.string().trim().min(3).max(500) });
const assignSchema = actionSchema.extend({ courierId: z.string().uuid() });

@ApiTags('Администрирование заказов')
@ApiBearerAuth()
@Controller('admin/orders')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
export class AdminOrdersController {
  constructor(private readonly orders: OrdersService, private readonly operations: OrderOperationsService) {}
  @Get() list(@CurrentUser() user: AuthUser) { return this.orders.list(user, 1, 100); }
  @Post(':id/confirm') confirm(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(new ZodSchemaPipe(actionSchema)) input: z.infer<typeof actionSchema>) {
    return this.operations.execute(user, id, 'CONFIRM', input.expectedVersion, input);
  }
  @Post(':id/reject') reject(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(new ZodSchemaPipe(rejectSchema)) input: z.infer<typeof rejectSchema>) {
    return this.operations.execute(user, id, 'REJECT', input.expectedVersion, input);
  }
  @Post(':id/resolve-problem') resolve(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(new ZodSchemaPipe(rejectSchema)) input: z.infer<typeof rejectSchema>) {
    return this.operations.execute(user, id, 'RESOLVE_ISSUE', input.expectedVersion, input);
  }
  @Post(':id/confirm-pickup') pickup(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(new ZodSchemaPipe(actionSchema)) input: z.infer<typeof actionSchema>) {
    return this.operations.execute(user, id, 'CONFIRM_PICKUP', input.expectedVersion, input);
  }
  @Post(':id/assign-courier') assign(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(new ZodSchemaPipe(assignSchema)) input: z.infer<typeof assignSchema>) {
    return this.operations.execute(user, id, 'ASSIGN_COURIER', input.expectedVersion, { ...input, metadata: { courierId: input.courierId } });
  }
}
