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

const transitionSchema = z.object({ toStatus: z.literal('COMPLETED'), version: z.number().int().positive() }).strict();

@ApiTags('Доставка')
@ApiBearerAuth()
@Controller('delivery')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('COURIER')
export class DeliveryWebController {
  constructor(private readonly courier: CourierService, private readonly operations: OrderOperationsService) {}
  @Get('assigned') async assigned(@CurrentUser() user: AuthUser) {
    const deliveries = await this.courier.deliveries(user);
    return deliveries.map((delivery) => ({
      deliveryId: delivery.id, orderId: delivery.orderId, number: delivery.order.number,
      status: delivery.order.status, version: delivery.order.version,
      address: delivery.addressSnapshot, customerName: delivery.recipientNameSnapshot,
      phone: delivery.recipientPhoneSnapshot, comment: delivery.address.comment,
      paymentStatus: delivery.order.paymentStatus, paymentMethod: delivery.order.paymentMethod,
      totalMinor: delivery.order.total,
      allowedTransitions: delivery.order.paymentStatus === 'PAID' ? ['COMPLETED'] : [],
    }));
  }
  @Post('orders/:id/transition') transition(@CurrentUser() user: AuthUser, @Param('id') orderId: string, @Body(new ZodSchemaPipe(transitionSchema)) input: z.infer<typeof transitionSchema>) {
    return this.operations.execute(user, orderId, 'COMPLETE_DELIVERY', input.version);
  }
}
