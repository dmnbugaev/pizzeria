import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { OrdersModule } from '../orders/orders.module.js';
import { AdminOrdersController } from './admin-orders.controller.js';
import { AdminDashboardController } from './admin-dashboard.controller.js';

@Module({ imports: [AuthModule, OrdersModule], controllers: [AdminOrdersController, AdminDashboardController] })
export class AdminModule {}
