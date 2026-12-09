import { Body, Controller, Param, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '@anime-pizza/contracts';
import { z } from 'zod';
import { CurrentUser, Roles } from '../auth/auth.decorators.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { ZodSchemaPipe } from '../../common/zod-schema.pipe.js';
import { PaymentOperationsService } from './payment-operations.service.js';

const paymentSchema = z.object({ idempotencyKey: z.string().uuid(), simulateFailure: z.boolean().default(false) }).strict();
const refundSchema = paymentSchema.extend({ reason: z.string().trim().min(3).max(500) });

@ApiTags('Платежи')
@ApiBearerAuth()
@Controller()
@UseGuards(JwtAuthGuard, RolesGuard)
export class PaymentsController {
  constructor(private readonly payments: PaymentOperationsService) {}
  @Post('orders/:id/payments') @Roles('CUSTOMER') pay(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(new ZodSchemaPipe(paymentSchema)) input: z.infer<typeof paymentSchema>) {
    return this.payments.payOnline(user, id, input.idempotencyKey, input.simulateFailure);
  }
  /**
   * Повтор оплаты. `:id` — идентификатор платежа (Payment.id).
   * Обратносовместимо принимается и orderId (ownership проверяется в обоих случаях).
   */
  @Post('payments/:id/retry') @Roles('CUSTOMER') retry(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(new ZodSchemaPipe(paymentSchema)) input: z.infer<typeof paymentSchema>) {
    return this.payments.retryPayment(user, id, input.idempotencyKey, input.simulateFailure);
  }
  @Post('orders/:id/collect-payment') @Roles('ADMIN', 'COURIER') collect(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(new ZodSchemaPipe(paymentSchema)) input: z.infer<typeof paymentSchema>) {
    return this.payments.collectDeferred(user, id, input.idempotencyKey, input.simulateFailure);
  }
  @Post('admin/orders/:id/refund') @Roles('ADMIN') refund(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(new ZodSchemaPipe(refundSchema)) input: z.infer<typeof refundSchema>) {
    return this.payments.refund(user, id, input.reason, input.idempotencyKey);
  }
}
