import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { OrdersModule } from '../orders/orders.module.js';
import { BusinessProcessesModule } from '../business-processes/business-processes.module.js';
import { DomainEventDispatcher } from '../business-processes/application/events/event-dispatcher.js';
import { ProcessExecutionRecorder } from '../business-processes/application/process-execution-recorder.js';
import { PrismaOutboxStore } from '../../infrastructure/outbox/prisma-outbox-store.js';
import { PrismaStreamAccess } from '../../infrastructure/realtime/prisma-stream-access.js';
import { RealtimeController } from './realtime.controller.js';
import { RealtimeService } from './realtime.service.js';
import { OutboxEventProcessor } from './outbox/outbox-processor.js';

@Module({
  imports: [AuthModule, OrdersModule, BusinessProcessesModule],
  controllers: [RealtimeController],
  providers: [
    PrismaOutboxStore,
    PrismaStreamAccess,
    {
      provide: OutboxEventProcessor,
      useFactory: (
        store: PrismaOutboxStore,
        dispatcher: DomainEventDispatcher,
        recorder: ProcessExecutionRecorder,
      ) => new OutboxEventProcessor(store, dispatcher, recorder),
      inject: [PrismaOutboxStore, DomainEventDispatcher, ProcessExecutionRecorder],
    },
    {
      provide: RealtimeService,
      useFactory: (processor: OutboxEventProcessor, access: PrismaStreamAccess) =>
        new RealtimeService(processor, access),
      inject: [OutboxEventProcessor, PrismaStreamAccess],
    },
  ],
})
export class RealtimeModule {}
