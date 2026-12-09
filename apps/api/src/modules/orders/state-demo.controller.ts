import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { Roles } from '../auth/auth.decorators.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { ZodSchemaPipe } from '../../common/zod-schema.pipe.js';
import { DomainError } from '../../common/domain-error.js';
import { ORDER_ACTION_DEFINITIONS, OrderContext, type OrderAction } from './domain/index.js';

const stateDemoSchema = z.object({
  status: z.string().min(1),
  action: z.string().min(1),
  fulfillmentType: z.enum(['PICKUP', 'DELIVERY']),
  paymentStatus: z.enum(['UNPAID', 'PENDING', 'PAID', 'REFUNDED']),
}).strict();

@ApiTags('Демонстрация архитектуры')
@ApiBearerAuth()
@Controller('demo')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
export class StateDemoController {
  @Post('state-transition')
  transition(@Body(new ZodSchemaPipe(stateDemoSchema)) input: z.infer<typeof stateDemoSchema>) {
    if (!(input.action in ORDER_ACTION_DEFINITIONS)) throw new DomainError('VALIDATION_FAILED', 'Неизвестное действие.');
    const order = OrderContext.restore({
      orderId: `demo-${crypto.randomUUID()}`,
      status: input.status as Parameters<typeof OrderContext.restore>[0]['status'],
      paymentStatus: input.paymentStatus,
      fulfillmentType: input.fulfillmentType,
      version: 1,
    });
    const transition = order.execute(input.action as OrderAction, {
      actor: { id: 'demo-admin', roles: ['ADMIN'] },
      reason: 'Контролируемая демонстрация State Machine.',
    });
    return { allowed: true, isolated: true, transition };
  }
}
