import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { OrdersModule } from '../orders/orders.module.js';
import { CourierController } from './courier.controller.js';
import { DeliveryWebController } from './delivery-web.controller.js';
import { CourierService } from './courier.service.js';

@Module({ imports: [AuthModule, OrdersModule], controllers: [CourierController, DeliveryWebController], providers: [CourierService] })
export class DeliveryModule {}
