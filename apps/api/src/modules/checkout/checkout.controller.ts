import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CheckoutConfirmSchema, QuoteRequestSchema, type AuthUser, type CheckoutConfirm, type QuoteRequest } from '@anime-pizza/contracts';
import { z } from 'zod';
import { CurrentUser, Roles } from '../auth/auth.decorators.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { ZodSchemaPipe } from '../../common/zod-schema.pipe.js';
import { OrderCheckoutFacade } from './order-checkout.facade.js';

const addressSchema = z.object({ address: z.string().trim().min(5).max(250) }).strict();

@ApiTags('Оформление заказа')
@ApiBearerAuth()
@Controller('checkout')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('CUSTOMER')
export class CheckoutController {
  constructor(private readonly checkout: OrderCheckoutFacade) {}
  @Post('quote') quote(@CurrentUser() user: AuthUser, @Body(new ZodSchemaPipe(QuoteRequestSchema)) input: QuoteRequest) {
    return this.checkout.previewQuote(user.id, input);
  }
  @Post('validate-address') address(@Body(new ZodSchemaPipe(addressSchema)) input: { address: string }) {
    return this.checkout.validateAddress(input.address);
  }
  @Post('confirm') confirm(@CurrentUser() user: AuthUser, @Body(new ZodSchemaPipe(CheckoutConfirmSchema)) input: CheckoutConfirm) {
    return this.checkout.confirm(user.id, input);
  }
}
