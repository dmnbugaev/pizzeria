import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '@anime-pizza/contracts';
import { z } from 'zod';
import { CurrentUser, Roles } from '../auth/auth.decorators.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { ZodSchemaPipe } from '../../common/zod-schema.pipe.js';
import { OrderOperationsService } from '../orders/application/order-operations.service.js';
import { KitchenService } from './kitchen.service.js';

const actionSchema = z.object({ expectedVersion: z.number().int().positive(), reason: z.string().trim().min(3).max(500).optional() }).strict();
const qualitySchema = actionSchema.extend({ passed: z.boolean(), reason: z.string().trim().min(3).max(500).optional() });
const problemSchema = actionSchema.extend({ reason: z.string().trim().min(3).max(500) });

const transitionSchema = z.object({ toStatus: z.enum(['COOKING', 'QUALITY_CHECK', 'PACKAGING', 'READY']), version: z.number().int().positive() }).strict();

@ApiTags('Кухня')
@ApiBearerAuth()
@Controller('kitchen')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('KITCHEN')
export class KitchenController {
  constructor(private readonly kitchen: KitchenService, private readonly operations: OrderOperationsService) {}
  @Get('orders') orders() { return this.kitchen.orders(); }
  @Get('queue') queue() { return this.kitchen.queue(); }
  @Post('orders/:id/transition') transition(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(new ZodSchemaPipe(transitionSchema)) input: z.infer<typeof transitionSchema>) {
    return this.kitchen.transition(user, id, input.toStatus, input.version);
  }
  @Get('resources') resources() { return this.kitchen.resources(); }
  @Post('orders/:id/accept') accept(@CurrentUser() user: AuthUser, @Param('id') id: string) { return this.kitchen.accept(id, user.id); }
  @Post('orders/:id/start') start(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(new ZodSchemaPipe(actionSchema)) input: z.infer<typeof actionSchema>) {
    return this.operations.execute(user, id, 'START_COOKING', input.expectedVersion, input);
  }
  @Post('orders/:id/complete-cooking') complete(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(new ZodSchemaPipe(actionSchema)) input: z.infer<typeof actionSchema>) {
    return this.operations.execute(user, id, 'COMPLETE_COOKING', input.expectedVersion, input);
  }
  @Post('orders/:id/quality-check') quality(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(new ZodSchemaPipe(qualitySchema)) input: z.infer<typeof qualitySchema>) {
    return this.operations.execute(user, id, input.passed ? 'QUALITY_PASSED' : 'QUALITY_FAILED', input.expectedVersion, input);
  }
  @Post('orders/:id/report-problem') problem(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(new ZodSchemaPipe(problemSchema)) input: z.infer<typeof problemSchema>) {
    return this.operations.execute(user, id, 'RAISE_ISSUE', input.expectedVersion, input);
  }
  @Post('orders/:id/package') package(@Param('id') id: string) { return this.kitchen.package(id); }
  @Post('orders/:id/ready') ready(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(new ZodSchemaPipe(actionSchema)) input: z.infer<typeof actionSchema>) {
    return this.operations.execute(user, id, 'MARK_READY', input.expectedVersion, input);
  }
}
