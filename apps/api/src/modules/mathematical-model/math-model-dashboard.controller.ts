import { Body, Controller, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { ZodSchemaPipe } from '../../common/zod-schema.pipe.js';
import { MathematicalModelService } from './mathematical-model.service.js';

const dashboardSchema = z.object({
  items: z.array(z.object({
    productId: z.string().min(1).max(100), quantity: z.number().int().min(1).max(20),
    basePriceMinor: z.number().int().nonnegative(), sizeCoefficient: z.number().positive().max(5),
    doughSurchargeMinor: z.number().int().nonnegative(),
    addonPricesMinor: z.array(z.number().int().nonnegative()).max(30),
  }).strict()).min(1).max(50),
  fulfillmentMethod: z.enum(['PICKUP', 'DELIVERY']), distanceKm: z.number().finite().nonnegative().max(100),
  promotionPercent: z.number().min(0).max(100), deliveryBaseMinor: z.number().int().nonnegative(),
  perKmRateMinor: z.number().int().nonnegative(), freeThresholdMinor: z.number().int().nonnegative().nullable(),
}).strict();

@ApiTags('Математическая модель')
@Controller('math-model')
export class MathModelDashboardController {
  constructor(private readonly model: MathematicalModelService) {}
  @Post('calculate') calculate(@Body(new ZodSchemaPipe(dashboardSchema)) input: z.infer<typeof dashboardSchema>) {
    return this.model.dashboardCalculation(input);
  }
}
