import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { PaymentsController } from './payments.controller.js';
import { PaymentOperationsService } from './payment-operations.service.js';

@Module({ imports: [AuthModule], controllers: [PaymentsController], providers: [PaymentOperationsService], exports: [PaymentOperationsService] })
export class PaymentsModule {}
