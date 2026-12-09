import { Body, Controller, Get, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { PizzaConfigurationSchema } from '@anime-pizza/contracts';
import { ZodSchemaPipe } from '../../common/zod-schema.pipe.js';
import { MathematicalModelService } from './mathematical-model.service.js';

const priceSchema = z.object({
  productId: z.string().uuid(), quantity: z.number().int().min(1).max(20),
  configuration: PizzaConfigurationSchema.optional(),
  fulfillmentMethod: z.enum(['PICKUP', 'DELIVERY']),
  distanceKm: z.number().finite().nonnegative().max(100).default(0), zoneId: z.string().uuid().optional(),
}).strict();
const estimationSchema = z.object({
  fulfillmentMethod: z.enum(['PICKUP', 'DELIVERY']), confirmMinutes: z.number().nonnegative().default(3),
  queueLength: z.number().int().nonnegative().default(0), perQueueItemMinutes: z.number().nonnegative().default(1),
  prepareMinutes: z.number().nonnegative().default(19), qualityMinutes: z.number().nonnegative().default(3),
  packMinutes: z.number().nonnegative().default(4), distanceKm: z.number().nonnegative().optional(),
  courierSpeedKmh: z.number().positive().optional(), courierWaitMinutes: z.number().nonnegative().optional(),
  handoffMinutes: z.number().nonnegative().optional(), customerHandoffMinutes: z.number().nonnegative().optional(),
}).strict();
const simulationSchema = z.object({ productId: z.string().uuid(), quantity: z.number().int().min(1).max(20), configuration: PizzaConfigurationSchema.optional(), addonPriceMinor: z.number().int().nonnegative().optional() }).strict();

@ApiTags('Математическая модель')
@Controller('model')
export class MathematicalModelController {
  constructor(private readonly model: MathematicalModelService) {}
  @Post('calculate-price') price(@Body(new ZodSchemaPipe(priceSchema)) input: z.infer<typeof priceSchema>) { return this.model.calculatePrice(input); }
  @Post('estimate-fulfillment') estimate(@Body(new ZodSchemaPipe(estimationSchema)) input: z.infer<typeof estimationSchema>) { return this.model.estimate(JSON.parse(JSON.stringify(input))); }
  @Post('simulate') simulate(@Body(new ZodSchemaPipe(simulationSchema)) input: z.infer<typeof simulationSchema>) { return this.model.simulate(input); }
  @Get('parameters') parameters() { return this.model.parameters(); }
  @Get('accuracy') accuracy() { return this.model.accuracy(); }
}
