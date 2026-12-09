import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { CatalogModule } from '../catalog/catalog.module.js';
import { CheckoutController } from './checkout.controller.js';
import { OrderCheckoutFacade } from './order-checkout.facade.js';

@Module({
  imports: [AuthModule, CatalogModule],
  controllers: [CheckoutController],
  providers: [OrderCheckoutFacade],
  exports: [OrderCheckoutFacade],
})
export class CheckoutModule {}
