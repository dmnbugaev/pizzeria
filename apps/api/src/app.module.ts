import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { validateEnvironment } from './config/environment.js';
import { RequestContextMiddleware } from './common/request-context.middleware.js';
import { HealthController } from './health.controller.js';
import { PrismaModule } from './infrastructure/prisma/prisma.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { CatalogModule } from './modules/catalog/catalog.module.js';
import { CartModule } from './modules/cart/cart.module.js';
import { CheckoutModule } from './modules/checkout/checkout.module.js';
import { OrdersModule } from './modules/orders/orders.module.js';
import { AdminModule } from './modules/admin/admin.module.js';
import { KitchenModule } from './modules/kitchen/kitchen.module.js';
import { PaymentsModule } from './modules/payments/payments.module.js';
import { DeliveryModule } from './modules/delivery/delivery.module.js';
import { NotificationsModule } from './modules/notifications/notifications.module.js';
import { MathematicalModelModule } from './modules/mathematical-model/mathematical-model.module.js';
import { BusinessProcessesModule } from './modules/business-processes/business-processes.module.js';
import { RealtimeModule } from './modules/realtime/realtime.module.js';
import { AdminManagementModule } from './modules/admin-management/admin-management.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnvironment, cache: true }),
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 120 }]),
    PrismaModule,
    AuthModule,
    CatalogModule,
    CartModule,
    CheckoutModule,
    OrdersModule,
    AdminModule,
    KitchenModule,
    PaymentsModule,
    DeliveryModule,
    NotificationsModule,
    MathematicalModelModule,
    BusinessProcessesModule,
    RealtimeModule,
    AdminManagementModule,
  ],
  controllers: [HealthController],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestContextMiddleware).forRoutes('{*path}');
  }
}
