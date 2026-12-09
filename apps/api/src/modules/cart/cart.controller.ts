import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CartItemInputSchema, type AuthUser, type CartItemInput } from '@anime-pizza/contracts';
import { z } from 'zod';
import { CurrentUser, Roles } from '../auth/auth.decorators.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { ZodSchemaPipe } from '../../common/zod-schema.pipe.js';
import { CartService } from './cart.service.js';

const updateCartItemSchema = CartItemInputSchema.partial().strict();

@ApiTags('Корзина')
@ApiBearerAuth()
@Controller('cart')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('CUSTOMER')
export class CartController {
  constructor(private readonly cart: CartService) {}
  @Get() get(@CurrentUser() user: AuthUser) { return this.cart.getCart(user.id); }
  @Delete() clear(@CurrentUser() user: AuthUser) { return this.cart.clear(user.id); }
  @Post('items') add(@CurrentUser() user: AuthUser, @Body(new ZodSchemaPipe(CartItemInputSchema)) input: CartItemInput) {
    return this.cart.addItem(user.id, input);
  }
  @Patch('items/:id') update(
    @CurrentUser() user: AuthUser, @Param('id') id: string,
    @Body(new ZodSchemaPipe(updateCartItemSchema)) input: z.infer<typeof updateCartItemSchema>,
  ) { return this.cart.updateItem(user.id, id, input); }
  @Delete('items/:id') remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.cart.removeItem(user.id, id);
  }
}
