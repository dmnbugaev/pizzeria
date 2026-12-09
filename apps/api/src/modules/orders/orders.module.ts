import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { CatalogModule } from '../catalog/catalog.module.js';
import { OrdersController } from './orders.controller.js';
import { StateDemoController } from './state-demo.controller.js';
import { OrdersService } from './orders.service.js';
import { PrismaOrderManagementRepository } from './application/prisma-order-management.repository.js';
import { OrderOperationsService } from './application/order-operations.service.js';

@Module({ imports: [AuthModule, CatalogModule], controllers: [OrdersController, StateDemoController], providers: [OrdersService, PrismaOrderManagementRepository, OrderOperationsService], exports: [OrdersService, OrderOperationsService] })
export class OrdersModule {}
