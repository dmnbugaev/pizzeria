import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { OrdersModule } from '../orders/orders.module.js';
import { KitchenController } from './kitchen.controller.js';
import { KitchenService } from './kitchen.service.js';

@Module({ imports: [AuthModule, OrdersModule], controllers: [KitchenController], providers: [KitchenService] })
export class KitchenModule {}
