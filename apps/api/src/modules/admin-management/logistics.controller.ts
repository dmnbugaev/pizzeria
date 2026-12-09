import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ZodSchemaPipe } from '../../common/zod-schema.pipe.js';
import { Roles } from '../auth/auth.decorators.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import {
  courierAvailabilitySchema,
  createKitchenResourceSchema,
  updateDeliveryZoneSchema,
  updateKitchenResourceSchema,
  uuidParamSchema,
  type CourierAvailabilityInput,
  type CreateKitchenResourceInput,
  type UpdateDeliveryZoneInput,
  type UpdateKitchenResourceInput,
} from './admin-management.schemas.js';
import { LogisticsService } from './logistics.service.js';

@ApiTags('Администрирование логистики')
@ApiBearerAuth()
@Controller('admin-management/logistics')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
export class LogisticsController {
  constructor(private readonly logistics: LogisticsService) {}

  // ---------- Ресурсы кухни ----------

  @Get('kitchen-resources')
  listKitchenResources() {
    return this.logistics.listKitchenResources();
  }

  @Post('kitchen-resources')
  createKitchenResource(@Body(new ZodSchemaPipe(createKitchenResourceSchema)) input: CreateKitchenResourceInput) {
    return this.logistics.createKitchenResource(input);
  }

  @Patch('kitchen-resources/:id')
  updateKitchenResource(
    @Param('id', new ZodSchemaPipe(uuidParamSchema)) id: string,
    @Body(new ZodSchemaPipe(updateKitchenResourceSchema)) input: UpdateKitchenResourceInput,
  ) {
    return this.logistics.updateKitchenResource(id, input);
  }

  /** Мягкое отключение вместо удаления. */
  @Delete('kitchen-resources/:id')
  deactivateKitchenResource(@Param('id', new ZodSchemaPipe(uuidParamSchema)) id: string) {
    return this.logistics.deactivateKitchenResource(id);
  }

  // ---------- Курьеры ----------

  @Get('couriers')
  listCouriers() {
    return this.logistics.listCouriers();
  }

  @Patch('couriers/:userId/availability')
  setCourierAvailability(
    @Param('userId', new ZodSchemaPipe(uuidParamSchema)) userId: string,
    @Body(new ZodSchemaPipe(courierAvailabilitySchema)) input: CourierAvailabilityInput,
  ) {
    return this.logistics.setCourierAvailability(userId, input);
  }

  // ---------- Зоны доставки ----------

  @Get('delivery-zones')
  listDeliveryZones() {
    return this.logistics.listDeliveryZones();
  }

  @Patch('delivery-zones/:id')
  updateDeliveryZone(
    @Param('id', new ZodSchemaPipe(uuidParamSchema)) id: string,
    @Body(new ZodSchemaPipe(updateDeliveryZoneSchema)) input: UpdateDeliveryZoneInput,
  ) {
    return this.logistics.updateDeliveryZone(id, input);
  }
}
